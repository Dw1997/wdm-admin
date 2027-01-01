import { expect, test, type Page } from '@playwright/test'

async function prepare(page: Page, balance = 1000, prepay = 0) {
  const keys: string[] = []
  const bodies: string[] = []
  const row = () => ({
    customer_id: 3, name: '测试客户', balance, pending_amount: balance + prepay || 100, overdue_amount: balance + prepay || 100,
    max_overdue_days: 3, term_label: '30 天', effective_credit: 2000, occupied_credit: 1500,
    available_credit: 500, return_credit_amount: balance ? 0 : 100, prepay_available: prepay, refundable_prepay: prepay,
  })
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    let data: unknown = []
    if (path.endsWith('/accounts')) data = { items: [row()], total: 1 }
    if (path.endsWith('/accounts/summary')) data = { ar_total: balance, buckets: {} }
    if (path.endsWith('/bills')) data = {
      summary: row(),
      bills: [{
        order_id: 12, order_no: 'WD0012', delivered_amount: 1000, paid_amount: 1000 - row().pending_amount,
        pending_amount: row().pending_amount, overdue_days: 3, discount_amount: 0,
        return_settled_amount: 0, delivered_at: '2026-12-26T12:00:00+08:00',
      }],
    }
    if (path.endsWith('/finance/payments') || /prepay-(offset|refund)$/.test(path)) {
      const key = req.headers()['idempotency-key']
      if (!keys.includes(key)) {
        if (path.endsWith('/finance/payments')) balance -= 100
        else {
          prepay -= 100
          if (path.endsWith('refund')) balance += 100
        }
      }
      keys.push(key)
      bodies.push(req.postData()!)
      if (keys.length === 1) return route.abort('timedout')
      data = { amount: 100, method: 'wechat', rounding_amount: 0, allocated_total: 100, balance_before: balance + 100,
        balance_after: balance, allocations: [{ order_id: 12, closed: false, amount: 100 }] }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/finance/credit')
  await page.getByText('核账', { exact: true }).first().click()
  await expect(page.locator('.settle-page h2')).toContainText('测试客户')
  return { keys, bodies }
}

test('部分收款超时复用原键，下一笔同额换键，返回刷新账期', async ({ page }) => {
  const { keys, bodies } = await prepare(page)
  const submit = page.getByText('提交平账', { exact: true })
  async function enterAmount() {
    await page.getByText('整数平', { exact: true }).click()
    await page.getByPlaceholder('0.00').fill('100')
    await page.getByPlaceholder('0.00').blur()
  }
  await enterAmount()
  await submit.click()
  await expect.poll(() => keys.length).toBe(1)
  await submit.click()
  await expect.poll(() => keys.length).toBe(2)
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(bodies[1]).toBe(bodies[0])
  await expect(page.locator('.settle-page .kpi.main .v')).toContainText('900.00')
  await enterAmount()
  await submit.click()
  await expect(page.locator('.settle-page .kpi.main .v')).toContainText('800.00')
  expect(keys[2]).not.toBe(keys[0])
  await page.getByText(/返回客户账期/).click()
  await expect(page.locator('.credit-page .kpi.main .v')).toContainText('800.00')
})

test('余额为零可查明细，不催款，额度按服务端占用展示', async ({ page }) => {
  await prepare(page, 0)
  await expect(page.locator('.kpis')).toContainText('75%')
  await page.getByText('查看账单明细', { exact: true }).click()
  await expect(page.locator('img.slip-img')).toBeVisible()
  await expect(page.getByText('复制图片', { exact: true })).toBeDisabled()
  await expect(page.getByText('下载图片', { exact: true })).toBeDisabled()
  await expect(page.getByText('附带收款码')).toHaveCount(0)
})

for (const [entry, action] of [
  ['预收抵扣账单', '确认抵扣'],
  ['退还预收（线下登记）', '确认登记退还'],
]) {
  test(entry + '超时重试使用同一幂等键', async ({ page }) => {
    const { keys, bodies } = await prepare(page, 900, 100)
    await page.getByText(entry, { exact: true }).click()
    const submit = page.getByText(action, { exact: true })
    await submit.click()
    await expect.poll(() => keys.length).toBe(1)
    await submit.click()
    await expect(submit).toBeHidden()
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).toBe(keys[0])
    expect(bodies[1]).toBe(bodies[0])
    await expect(page.getByText(entry, { exact: true })).toHaveCount(0)
  })
}

test('冲突后清空过期分配并刷新账单', async ({ page }) => {
  await prepare(page)
  await page.route('**/finance/payments', route => route.fulfill({
    status: 409, json: { code: 409, message: '订单已结清', data: { error_code: 'conflict' } },
  }))
  await page.getByText('整数平', { exact: true }).click()
  await page.getByPlaceholder('0.00').fill('100')
  await page.getByPlaceholder('0.00').blur()
  const reload = page.waitForRequest('**/finance/customers/3/bills')
  await page.getByText('提交平账', { exact: true }).click()
  await reload
  await expect(page.getByRole('button', { name: '提交平账' })).toBeDisabled()
  await expect(page.locator('.seg .on')).toHaveText('按单平')
})

test('仅逾期收款单大小写金额不超过往来正余额', async ({ page }) => {
  await prepare(page, 900, 100)
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      this.canvas.dataset.lines = (this.canvas.dataset.lines || '') + text + '|'
      if (text.startsWith('人民币')) document.body.dataset.drawn = this.canvas.dataset.lines
      draw.call(this, text, x, y)
    }
  })
  await page.getByText('生成收款单', { exact: true }).click()
  await page.getByText(/仅逾期账单/).click()
  await expect(page.locator('body')).toHaveAttribute('data-drawn', /仅逾期.*¥900\.00.*玖佰元整/)
})

for (const mode of ['整数平', '按单平']) {
  test(mode + '输入金额后直接切换收款方式，入账使用最终选项', async ({ page }) => {
    await page.setViewportSize({ width: 1536, height: 1000 })
    const { bodies } = await prepare(page)
    if (mode === '整数平') await page.getByText(mode, { exact: true }).click()
    else await page.getByText('WD0012', { exact: true }).first().click()
    const amount = page.getByPlaceholder('0.00')
    for (const [value, method] of [['12.34', '现金'], ['1000', '其他'], ['960', '支付宝'], ['1000', '微信'], ['12.34', '现金']]) {
      await amount.fill(value)
      await page.locator('.method-btn').filter({ hasText: method }).click()
      await expect(page.locator('.method-btn.on')).toHaveText(method, { timeout: 1200 })
    }
    await page.getByText('提交平账', { exact: true }).click()
    await expect.poll(() => bodies.length).toBe(1)
    expect(JSON.parse(bodies[0])).toMatchObject({ amount: '12.34', method: 'cash' })
  })
}
