import { expect, test } from '@playwright/test'

test('供应商切换、超时重试、跨页历史与双侧平账', async ({ page }) => {
  const keys: string[] = []
  let reversed = false
  const vendors = [{ id: 1, name: '甲供货商' }, { id: 2, name: '乙供货商' }]
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    let data: unknown = { items: [], total: 0 }
    if (path.endsWith('/vendors')) data = { items: vendors, total: 2 }
    if (path.endsWith('/account')) {
      const id = Number(path.split('/').at(-2))
      if (id === 1) await new Promise(resolve => setTimeout(resolve, 400))
      data = { vendor_id: id, vendor_name: vendors[id - 1].name, payable_balance: id === 1 ? '999' : '1200',
        linked_customers: [{ id: 3, name: '乙客户' }], linked_customer_id: 3, linked_customer_name: '乙客户', customer_ar_balance: '800' }
    }
    if (path.endsWith('/vendor-payments')) {
      keys.push(req.headers()['idempotency-key'])
      if (keys.length === 1) return route.abort('timedout')
      data = { warnings: [{ code: 'vendor_prepaid', message: '已登记预付' }] }
    }
    if (path.endsWith('/settlement-bills')) {
      const left = url.searchParams.get('side') === 'purchase'
      const pending = left ? '1200' : '800'
      data = { items: [{ id: 5, no: left ? '5' : 'XS5', date: '2026-12-30', total: pending, pending, offset: '0', paid: '0' }],
        total: 1, balance: pending, pending_total: pending }
    }
    if (path.endsWith('/preview')) data = { snapshot: 'ok', amount: '800', vendor_payable_balance: '150', customer_ar_balance: '0', lines: [
      { side: 'purchase', id: 5, no: '5', before: '1200', offset: '800', transfer: '250', after: '150' },
      { side: 'sale', id: 5, no: 'XS5', before: '800', offset: '800', transfer: '0', after: '0' }] }
    if (path.endsWith('/12/reverse-preview')) data = {
      snapshot: 'undo', customer_ar_balance: '800', vendor_payable_balance: '950', amount: '-800', lines: [],
    }
    if (path.endsWith('/12/reverse')) {
      expect(req.postDataJSON()).toEqual({ snapshot: 'undo', reason: '重复对单' })
      expect(req.headers()['idempotency-key']).toBeTruthy()
      reversed = true
      data = { offset: { id: 13 } }
    }
    if (path.endsWith('/ledger-offsets')) {
      if (req.method() === 'POST') {
        expect(req.postDataJSON()).toMatchObject({ snapshot: 'ok', vendor_id: 2, customer_id: 3, direction: 'pay', transfer: '250.00' })
        expect(req.headers()['idempotency-key']).toBeTruthy()
        data = { offset: { id: 12 } }
      } else data = { items: url.searchParams.get('page') === '3' ? [{
        id: 12, vendor_id: 2, vendor_name: '乙供货商', customer_name: '乙客户', amount: '800',
        direction: 'pay', transfer: '250', vendor_payment_id: 4, is_reversed: reversed, occurred_at: '2026-12-30',
        lines: [{ side: 'purchase', id: 5, no: '5', before: '1200', offset: '800', transfer: '250', after: '150' }],
      }] : [], total: 60 }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/suppliers/transactions')
  await page.getByText('乙供货商', { exact: true }).first().click()
  await expect(page.locator('.stat-card.highlight')).toContainText('1200.00')
  await page.waitForTimeout(500)
  await expect(page.locator('.stat-card.highlight')).toContainText('1200.00')
  await page.getByText('登记付款', { exact: true }).click()
  await page.getByPlaceholder('付款金额').fill('1300')
  for (let i = 1; i <= 2; i++) {
    await page.getByText('确认付款', { exact: true }).click()
    await expect.poll(() => keys.length).toBe(i)
  }
  expect(keys[0]).toBeTruthy()
  expect(keys[0]).toBe(keys[1])
  await expect(page.getByText('已登记预付')).toBeVisible()
  await page.getByText('手动平账', { exact: true }).click()
  for (const side of ['purchase', 'sale']) await page.locator('.' + side + ' .bill-row input[type=checkbox]').check()
  await page.getByText('我转给他', { exact: true }).first().click()
  await page.getByPlaceholder('实际金额').fill('250')
  await page.getByPlaceholder('实际金额').blur()
  await page.getByText('确认平账', { exact: true }).click()
  await page.getByText('确认登记', { exact: true }).click()
  await expect(page.getByText('平账成功 #12')).toBeVisible()
  await page.getByText('平账记录', { exact: true }).click()
  await page.locator('.offset-pager').getByText('3', { exact: true }).click()
  await page.getByText('撤销互抵', { exact: true }).click()
  await expect(page.getByText('保留实款 我转给他 ¥250')).toBeVisible()
  await expect(page.getByText(/撤销后应付 ¥950/)).toBeVisible()
  await page.getByPlaceholder('请输入撤销原因（必填）').fill('重复对单')
  await page.getByText('确认撤销', { exact: true }).click()
  await expect.poll(() => reversed).toBe(true)
})
