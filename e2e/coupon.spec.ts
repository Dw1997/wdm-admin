import { expect, test } from '@playwright/test'

test('发券独立加载第 21 个可发模板，网络失败重试沿用原键', async ({ page }) => {
  const keys: string[] = []
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.slice('/api/v1'.length)
    let data: unknown = { items: [], total: 0 }
    if (path === '/auth/me') data = { id: 1, role: 'admin', permissions: ['*'] }
    if (path === '/customers') data = { items: [{ id: 9, name: '测试客户' }], total: 1 }
    if (path === '/coupons/templates' && url.searchParams.get('issuable_only') === 'true') {
      const size = Number(url.searchParams.get('page_size'))
      const start = (Number(url.searchParams.get('page')) - 1) * size
      data = { total: 21, items: Array.from({ length: 21 }, (_, i) => ({
        id: i + 1, name: '测试券' + (i + 1), status: 'active', amount: '9.50', min_order_amount: '99.50',
      })).slice(start, start + size) }
    }
    if (path === '/coupons/issue') {
      expect(req.postDataJSON().template_id).toBe(21)
      keys.push(req.headers()['idempotency-key'])
      if (keys.length === 1) return route.abort()
      data = { issued_customer_count: 1, issued_coupon_count: 1 }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/customers/coupons')
  await page.getByRole('button', { name: '发放优惠券' }).click()
  const selects = page.locator('.n-modal .n-select')
  await selects.first().click()
  await selects.first().locator('input').fill('测试券21')
  await page.getByText('测试券21（¥9.50，满¥99.50）', { exact: true }).click()
  await selects.last().click()
  await page.getByText('测试客户', { exact: true }).click()
  await page.keyboard.press('Escape')
  const send = page.getByRole('button', { name: '确认发放' })
  await send.click()
  await expect.poll(() => keys.length).toBe(1)
  await send.click()
  await expect.poll(() => keys.length).toBe(2)
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
})

test('新建模板快速连点只发一次，断网后重试使用同一个键', async ({ page }) => {
  const keys: string[] = []
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    let data: unknown = { items: [], total: 0 }
    if (path.endsWith('/auth/me')) data = { id: 1, role: 'admin', permissions: ['*'] }
    if (path.endsWith('/coupons/templates') && req.method() === 'POST') {
      keys.push(req.headers()['idempotency-key'])
      expect(req.postDataJSON().name).toBe('节日券')
      if (keys.length === 1) return route.abort()
      data = { id: 1, ...req.postDataJSON() }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/customers/coupons')
  await page.getByRole('button', { name: '新建模板' }).click()
  await page.locator('.n-modal input').first().fill(' 节日券 ')
  const save = page.getByRole('button', { name: '保存', exact: true })
  await save.evaluate(button => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await expect.poll(() => keys.length).toBe(1)
  await save.click()
  await expect(page.locator('.n-modal')).toHaveCount(0)
  expect(keys.length).toBe(2)
  expect(keys[0]).toBeTruthy()
  expect(keys[0]).toBe(keys[1])
})

test('送达前改价后显示服务端退券提醒', async ({ page }) => {
  const item = { id: 3, sku_id: 3, spu_name: '八角', unit: '袋', quantity: '2',
    unit_price: '120.00', cost_price: '50.00', amount: '240.00', supplier_id: 0 }
  const order = { id: 5, order_no: 'CP5', customer_id: 9, customer_name: '测试客户',
    status: 'delivering', pay_status: 'unpaid', source: 'phone_in', delivery_mode: 'local',
    total_amount: '240.00', coupon_amount: '20.00', items: [item] }
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    let data: unknown = { items: [], total: 0 }
    if (path.endsWith('/auth/me')) data = { id: 1, role: 'admin', permissions: ['*'] }
    if (path.endsWith('/orders/5')) data = order
    if (path.includes('approvals')) data = []
    if (path.endsWith('/orders/5/price-adjustments')) {
      expect(Number(req.postDataJSON().items[0].new_unit_price)).toBe(60)
      Object.assign(item, { unit_price: '60.00', amount: '120.00' })
      Object.assign(order, { total_amount: '120.00', coupon_amount: '0.00' })
      data = { order, adjustment: { id: 1, status: 'approved' },
        warnings: [{ code: 'coupon_released', message: '商品金额未达到用券门槛，已退回优惠券' }] }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/order-center/detail/5')
  await page.getByRole('button', { name: '现场改价' }).click()
  await page.locator('.n-modal input').first().fill('60')
  await page.getByRole('button', { name: '提交改价' }).click()
  await expect(page.getByText('商品金额未达到用券门槛，已退回优惠券')).toBeVisible()
})
