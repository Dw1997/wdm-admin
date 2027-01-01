import { expect, test, type Page } from '@playwright/test'

async function openOrder(page: Page, mode = 'local', priceSource = 'suggested') {
  const customers = [1, 2].map(id => ({ id, name: '测试客户' + id, default_delivery_mode: mode, default_freight_mode: 'deduct' }))
  const skus = [11, 12].map(id => ({ id, spu_id: 7, specs: { 规格: id === 11 ? '斤' : '箱' }, allow_decimal: true }))
  const state = { costs: [] as number[], orders: [] as any[], keys: [] as string[], failOnce: false }
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname.slice('/api/v1'.length)
    let data: any = { items: [], total: 0 }
    if (path === '/customers') data = customers
    if (/^\/customers\/\d+$/.test(path)) data = customers[Number(path.split('/')[2]) - 1]
    if (path.endsWith('/upcoming-trips')) data = { trips: [{ trip_id: 8, is_default: true, within_pool_days: true }],
      existing_orders: [{ order_no: 'A1', order_id: 5, trip_id: 8 }], freight_lines: [] }
    if (path.endsWith('/frequent-skus')) data = [{ sku_id: 11, spu_name: '八角', sku_spec: '斤' }]
    if (path === '/spus') data = { items: [{ id: 7, name: '八角' }], total: 1 }
    if (path === '/spus/7') data = { id: 7, name: '八角', supplier_id: 0 }
    if (path === '/spus/7/skus') data = { items: skus, total: 2 }
    if (path === '/skus/11') {
      if (req.method() === 'PUT') state.costs.push(req.postDataJSON().cost_price)
      data = skus[0]
    }
    if (path === '/coupons/customer-available') data = { items: [{ id: 9, name: '优惠券甲', amount: '5', min_order_amount: '1' }] }
    if (path === '/prices/quote') {
      const body = req.postDataJSON()
      data = { items: body.items.map(({ sku_id }: any) => ({
        sku_id, unit_price: sku_id === 12 ? '40' : body.customer_id === 1 ? '15' : '18',
        cost_price: '9', min_price: '10', stock_available: '8', price_source: priceSource,
      })) }
    }
    if (path === '/orders' && req.method() === 'POST') {
      state.orders.push(req.postDataJSON())
      state.keys.push(req.headers()['idempotency-key'])
      if (state.failOnce) { state.failOnce = false; return route.abort() }
      data = { order: { id: 5, order_no: 'A1', items: [] }, warnings: [] }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/order-center/create?customer_id=1')
  await page.getByRole('button', { name: /八角/ }).click()
  await expect(page.locator('.price-cell input').first()).toHaveValue('15')
  return state
}

test('数量失焦的报价响应保留正在输入的售价和成本', async ({ page }) => {
  await openOrder(page)
  for (const [selector, value] of [['.price-cell', '13'], ['.money-cell', '8']]) {
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/prices/quote', async route => {
      await pending
      await route.fallback()
    }, { times: 1 })
    const input = page.locator(selector + ' input').first()
    await page.locator('.num-cell input').first().focus()
    await input.fill(value)
    const save = page.getByRole('button', { name: /^保\s*存$/ })
    await expect(save).toBeDisabled()
    release()
    await expect(save).toBeEnabled()
    await expect(input).toHaveValue(value, { timeout: 1000 })
  }
})

test('取消覆盖已有专属价时不提交订单', async ({ page }) => {
  const state = await openOrder(page, 'local', 'contract')
  const price = page.locator('.price-cell input').first()
  await price.fill('12')
  await price.blur()
  await page.getByText('以后也按此价').click()
  let prompt = ''
  page.once('dialog', async dialog => { prompt = dialog.message(); await dialog.dismiss() })
  await page.getByRole('button', { name: /^保\s*存$/ }).click()
  expect(prompt).toContain('覆盖')
  expect(state.orders).toHaveLength(0)
})

test('手改价和保存勾选不带到另一客户或规格，空成本不更新', async ({ page }) => {
  const state = await openOrder(page)
  const price = page.locator('.price-cell input').first()
  const cost = page.locator('.money-cell input').first()
  await cost.fill('')
  await cost.blur()
  await expect(cost).toHaveValue('9')
  expect(state.costs).toEqual([])
  for (const [selector, label, expected] of [['.header-grid .n-select', '测试客户2', '18'], ['td.sku-cell .n-select', '箱', '40']]) {
    await price.fill('12')
    await price.blur()
    await page.getByText('以后也按此价').click()
    await page.locator(selector).first().click()
    await page.locator('.n-base-select-option').filter({ hasText: label }).first().click()
    await expect(price).toHaveValue(expected)
    await expect(page.getByText('以后也按此价')).toHaveCount(0)
  }
})

test('运费抵扣限制收款，断网重试复用幂等键，成功不能重复保存', async ({ page }) => {
  const state = await openOrder(page, 'freight')
  await page.getByPlaceholder('留空按 0 元').fill('5')
  await expect(page.locator('.totals')).toContainText('应收 ¥10.00')
  const save = page.getByRole('button', { name: /^保\s*存$/ })
  await page.getByPlaceholder('留空挂应收').fill('15')
  await save.click()
  await expect(page.getByText('收款金额不能超过应收合计')).toBeVisible()
  expect(state.orders).toHaveLength(0)
  await page.getByPlaceholder('留空挂应收').fill('10')
  state.failOnce = true
  await save.click()
  await expect.poll(() => state.keys.length).toBe(1)
  await save.click()
  await expect.poll(() => state.keys.length).toBe(2)
  expect(state.keys[0]).toBeTruthy()
  expect(state.keys[0]).toBe(state.keys[1])
  await expect(page.getByText('录下一单', { exact: true })).toBeVisible()
  await expect(save).toHaveCount(0)
})

test('合单确认明确告知用券变化，选择新建保留券', async ({ page }) => {
  const state = await openOrder(page, 'route')
  await page.locator('.trip-field .n-switch').click()
  await page.locator('.coupon-inline .n-select').click()
  await page.locator('.n-base-select-option').filter({ hasText: '优惠券甲' }).click()
  const dialog = page.waitForEvent('dialog')
  const click = page.getByRole('button', { name: /^保\s*存$/ }).click()
  const confirm = await dialog
  const msg = confirm.message()
  await confirm.dismiss()
  await click
  expect(msg).toContain('优惠券')
  expect(msg).toContain('15.00')
  await expect.poll(() => state.orders[0]?.customer_coupon_id).toBe(9)
})

test('成本更新时阻止保存，同规格重报保留本单手改价', async ({ page }) => {
  const state = await openOrder(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/skus/11', async route => {
    await pending
    await route.fallback()
  })
  const price = page.locator('.price-cell input').first()
  await price.fill('12')
  await price.blur()
  const cost = page.locator('.money-cell input').first()
  await cost.fill('0')
  await cost.blur()
  const save = page.getByRole('button', { name: /^保\s*存$/ })
  await expect(save).toBeDisabled()
  release()
  await expect(save).toBeEnabled()
  expect(state.costs).toEqual([0])
  await expect(price).toHaveValue('12')
  await save.click()
  await expect.poll(() => state.orders[0]?.items[0]?.unit_price).toBe('12')
  expect(state.orders[0].items[0].save_as_customer_price).toBe(false)
})

test('客户切换乱序响应不覆盖新客户报价', async ({ page }) => {
  await openOrder(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/customers/2', async route => {
    await pending
    await route.fallback()
  })
  for (const id of [2, 1]) {
    await page.locator('.header-grid .n-select').first().click()
    await page.locator('.n-base-select-option').filter({ hasText: '测试客户' + id }).first().click()
  }
  await expect(page.locator('.price-cell input').first()).toHaveValue('15')
  release()
  await expect(page.getByRole('button', { name: /^保\s*存$/ })).toBeEnabled()
  await expect(page.locator('.price-cell input').first()).toHaveValue('15')
  await expect(page.locator('.customer-summary')).toContainText('测试客户1')
})

test('四位成本按原精度预估，汇总后按分舍入', async ({ page }) => {
  const state = await openOrder(page)
  await page.route('**/prices/quote', route => route.fulfill({ json: { code: 200, data: {
    items: [{ sku_id: 11, unit_price: '15', cost_price: '12.3456', min_price: '10', price_source: 'suggested' }],
  } } }))
  const qty = page.locator('.num-cell input').first()
  await qty.fill('1000')
  await qty.blur()
  const cost = page.locator('.money-cell input').first()
  await expect(cost).toHaveValue('12.3456')
  await expect(page.locator('.totals')).toContainText('商品成本 ¥12345.60')
  await expect(page.locator('.totals')).toContainText('预计总利润 ¥2654.40')
  await cost.fill('12.3457')
  await cost.blur()
  await expect.poll(() => state.costs).toEqual([12.3457])
})

test('扫码立即按 Tab 保留条码对应的箱规，不套用旧列表首个规格', async ({ page }) => {
  const state = await openOrder(page)
  await page.route('**/skus/by-barcode/*', route => route.fulfill({ json: {
    code: 200, data: { id: 12, spu_id: 7, is_enabled: true },
  } }))
  const input = page.locator('td.product-cell input').nth(1)
  await input.fill('12345678')
  await input.press('Tab')
  await expect(page.locator('.price-cell input').nth(1)).toHaveValue('40', { timeout: 3000 })
  const quantity = page.locator('td.num-cell input').nth(1)
  await expect(quantity).toBeFocused()
  await page.getByRole('button', { name: /^保\s*存$/ }).click()
  await expect.poll(() => state.orders[0]?.items[1]?.sku_id).toBe(12)
})

test('客户搜索失败或为空时 Tab 不沿用旧客户并保留焦点', async ({ page }) => {
  await openOrder(page)
  const input = page.locator('.header-grid .n-select input').first()
  await page.route('**/customers?**', route => route.fulfill({ json: {
    code: 200, data: [{ id: 2, name: '测试客户2' }],
  } }), { times: 1 })
  const found = page.waitForResponse(res => res.url().includes('/customers?'))
  await input.fill('客户2')
  await found
  await expect(page.locator('.n-base-select-option').filter({ hasText: '测试客户2' })).toBeVisible()
  for (const empty of [false, true]) {
    await page.route('**/customers?**', route => empty
      ? route.fulfill({ json: { code: 200, data: [] } }) : route.abort(), { times: 1 })
    await input.fill(empty ? '无匹配' : '请求失败')
    const done = page.waitForEvent(empty ? 'requestfinished' : 'requestfailed',
      req => req.url().includes('/customers?'))
    await input.press('Tab')
    await done
    await expect(input).toBeFocused({ timeout: 1500 })
    await expect(page.locator('.customer-summary')).toContainText('测试客户1')
  }
})

test('待配送单拒绝失效的历史发运日期', async ({ page }) => {
  const state = await openOrder(page, 'freight')
  await page.route('**/customers/2/upcoming-trips', route => route.fulfill({ json: { code: 200, data: {
    trips: [], existing_orders: [], freight: { line_id: 9, ship_date: '2000-01-01' },
    freight_lines: [{ line_id: 9, line_name: '测试线', ship_date: '2000-01-01', depart_time: '08:00' }],
  } } }))
  await page.locator('.header-grid .n-select').first().click()
  await page.locator('.n-base-select-option').filter({ hasText: '测试客户2' }).click()
  await page.locator('.trip-field .n-switch').click()
  await page.getByRole('button', { name: /^保\s*存$/ }).click()
  await expect(page.getByText('发运日期不能早于今天')).toBeVisible({ timeout: 2500 })
  expect(state.orders).toHaveLength(0)
})

test('连续扫码时晚到的第一条结果不覆盖新规格', async ({ page }) => {
  const state = await openOrder(page)
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  await page.route('**/skus/by-barcode/*', async route => {
    const slow = route.request().url().endsWith('11111111')
    if (slow) await blocked
    await route.fulfill({ json: { code: 200, data: { id: slow ? 11 : 12, spu_id: 7, is_enabled: true } } })
  })
  const input = page.locator('td.product-cell input').nth(1)
  const sent = page.waitForRequest('**/skus/by-barcode/11111111')
  await input.fill('11111111')
  await sent
  await input.fill('22222222')
  await input.press('Tab')
  await expect(page.locator('td.num-cell input').nth(1)).toBeFocused()
  const late = page.waitForResponse('**/skus/by-barcode/11111111')
  release()
  await late
  await page.getByRole('button', { name: /^保\s*存$/ }).click()
  await expect.poll(() => state.orders[0]?.items[1]?.sku_id).toBe(12)
})

test('正常搜索按 Tab 选择客户和商品首项，多规格跳转规格', async ({ page }) => {
  await openOrder(page)
  await page.route('**/customers?**', route => route.fulfill({ json: {
    code: 200, data: [{ id: 2, name: '测试客户2' }],
  } }))
  const customer = page.locator('.header-grid .n-select input').first()
  await customer.fill('客户2')
  await customer.press('Tab')
  await expect(page.locator('.customer-summary')).toContainText('测试客户2')
  const product = page.locator('td.product-cell input').nth(1)
  await product.fill('八角')
  await product.press('Tab')
  await expect(page.locator('.price-cell input').nth(1)).toHaveValue('18')
  await expect(page.locator('td.sku-cell').nth(1).locator(':focus')).toHaveCount(1)
})

test('常购商品失效，重新报价后不提交', async ({ page }) => {
  const state = await openOrder(page)
  await page.route('**/prices/quote', route => route.fulfill({ json: { code: 200, data: {
    items: [{ sku_id: 11, spu_name: '八角', unit_price: '15', is_enabled: false }],
  } } }))
  await page.getByRole('button', { name: /八角/ }).click()
  await expect(page.getByText(/八角：商品已删除或规格已停用/)).toBeVisible()
  await page.getByRole('button', { name: /^保\s*存$/ }).click()
  await expect(page.getByText(/报价未完成/)).toBeVisible()
  expect(state.orders).toHaveLength(0)
})
