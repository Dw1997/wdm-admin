import { expect, test, type Page } from '@playwright/test'

async function prepare(page: Page, count = 0) {
  const items = Array.from({ length: count }, (_, i) => ({
    id: i + 1, spu_id: 7, specs: { 规格: '件', 口味: '味' + (i % 50), ...(count > 50 ? { 品种: String(Math.floor(i / 50)) } : {}) }, base_qty: '1.00',
    cost_price: '0.0000', price_method: 'percent', price_value: '0',
    min_price_method: 'amount', min_price_value: '5', barcode: '690' + i,
  }))
  const product = { id: 7, name: '八角', code: 'A', base_unit: '件', main_unit: '件',
    main_images: [], detail_images: [], sku_attributes: [
      { name: '规格', values: ['件'] }, { name: '口味', values: items.slice(0, 50).map(i => i.specs.口味) },
      ...(count > 50 ? [{ name: '品种', values: Array.from({ length: count / 50 }, (_, i) => String(i)) }] : []),
    ] }
  const state = { lists: 0, saves: [] as any[], failSecond: false }
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.slice('/api/v1'.length)
    let data: any = {}
    if (path === '/categories/tree') data = []
    if (path === '/vendors') data = { items: [], total: 0 }
    if (path === '/spus/7/skus') {
      const start = (Number(url.searchParams.get('page')) - 1) * 20
      if (start && state.failSecond) return route.fulfill({ status: 500, json: {} })
      data = { items: items.slice(start, start + 20), total: count }
    } else if (path === '/spus/7' || path === '/spus') {
      if (req.method() !== 'GET') {
        state.saves.push(req.postDataJSON())
        data = { warnings: [], affected_customer_prices: [], spu: product }
      } else if (path === '/spus/7') data = product
      else { state.lists++; data = { items: [], total: 0 } }
    } else if (path === '/skus/price-preview') {
      data = { items: req.postDataJSON().items.map(() => ({
        suggested_price: '1.01', min_price: '1.00', cost_per_base_unit: '0.0313',
      })) }
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  return state
}

for (const count of [20, 21, 50, 500]) {
  test('编辑时全量保留 ' + count + ' 个规格', async ({ page }) => {
    test.setTimeout(90000)
    const state = await prepare(page, count)
    await page.goto('/spus/edit/7')
    await expect(page.getByText(count + ' 个 SKU', { exact: true })).toBeVisible()
    await expect(page.locator('.sku-tr')).toHaveCount(Math.min(count, 50))
    await page.getByPlaceholder(/请输入商品标题/).fill('改名')
    await page.getByPlaceholder('扫码枪录入').first().fill('新条码')
    await page.getByText('保存商品', { exact: true }).click()
    await expect.poll(() => state.saves.length).toBe(1)
    expect(state.saves[0].skus.map((s: any) => [s.id, s.min_price_value, s.barcode])).toEqual(
      Array.from({ length: count }, (_, i) => [i + 1, 5, i === 0 ? '新条码' : '690' + i]))
  })
}

test('分页失败时禁止保存，重试后恢复', async ({ page }) => {
  const state = await prepare(page, 21)
  state.failSecond = true
  await page.goto('/spus/edit/7')
  await expect(page.getByText('重试', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存商品' })).toBeDisabled()
  state.failSecond = false
  await page.getByText('重试', { exact: true }).click()
  await expect(page.locator('.sku-tr')).toHaveCount(21)
})

test('上传期间等待，保存刷新列表，再次新建清空表单', async ({ page }) => {
  const state = await prepare(page)
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  await page.route('**/upload/image', async route => {
    await pending
    await route.fulfill({ json: { code: 200, data: { url: '/cover.png' } } })
  })
  await page.goto('/spus/list')
  const create = page.locator('.page-header').getByText('新建商品')
  await create.click()
  const name = page.getByPlaceholder(/请输入商品标题/)
  await name.fill('八角')
  const code = page.getByPlaceholder(/自定义编号/)
  await expect(code).toHaveValue(/SPU-/)
  const first = await code.inputValue()
  await page.locator('input[type=file]').first().setInputFiles({ name: '图.png', mimeType: 'image/png', buffer: Buffer.from('test') })
  const save = page.getByRole('button', { name: '保存商品' })
  await expect(save).toBeDisabled()
  finish()
  await save.click()
  await expect.poll(() => state.lists).toBe(2)
  expect(state.saves[0].main_images).toEqual(['/cover.png'])
  await create.click()
  await expect(code).toHaveValue(/SPU-/)
  expect(await code.inputValue()).not.toBe(first)
  await expect(name).toHaveValue('')
})

test('改名保留条码、成本和试算结果，删除可取消', async ({ page }) => {
  const state = await prepare(page)
  await page.goto('/spus/create')
  await page.getByPlaceholder(/请输入商品标题/).fill('八角')
  await page.getByPlaceholder(/属性名/).first().fill('干度')
  const value = page.getByPlaceholder(/属性值/).first()
  await value.fill('全干')
  await page.getByPlaceholder('成本价').fill('1.2345')
  await page.getByPlaceholder('扫码枪录入').fill('690001')
  await value.fill('足干')
  await expect(page.getByPlaceholder('扫码枪录入')).toHaveValue('690001')
  await expect(page.getByText('预估 ¥1.01')).toBeVisible()
  await page.getByTitle('删除属性值').click()
  await page.locator('.n-dialog').getByText('取消').click()
  await expect(value).toHaveValue('足干')
  await page.getByText('保存商品', { exact: true }).click()
  await expect.poll(() => state.saves.length).toBe(1)
  expect(state.saves[0].skus[0]).toMatchObject({ specs: { 干度: '足干' }, cost_price: 1.2345, barcode: '690001' })
})

test('拆零基础单位只读，主包装换算清空不能按 1 提交', async ({ page }) => {
  const state = await prepare(page)
  await page.goto('/spus/create')
  await page.getByPlaceholder(/请输入商品标题/).fill('八角')
  await page.locator('.unit-split-bar .n-switch').click()
  const ratio = page.getByPlaceholder('如 40 或 6')
  await ratio.fill('40')
  await ratio.blur()
  const qty = page.locator('.unit-input-wrap input')
  await expect(qty.nth(1)).toBeDisabled()
  await qty.first().fill('')
  await page.getByText('保存商品', { exact: true }).click()
  await expect(page.getByText(/第 1 行单位或换算量无效/)).toBeVisible()
  expect(state.saves).toHaveLength(0)
  await qty.first().fill('38')
  await ratio.fill('45')
  await ratio.blur()
  await page.getByText('保存商品', { exact: true }).click()
  await expect.poll(() => state.saves.length).toBe(1)
  expect(state.saves[0].skus.map((s: any) => s.base_qty)).toEqual([38, 1])
})


test('仅修改名称不重写规格和历史换算', async ({ page }) => {
  const state = await prepare(page, 21)
  await page.goto('/spus/edit/7')
  await page.getByPlaceholder(/请输入商品标题/).fill('只改名称')
  await page.getByText('保存商品', { exact: true }).click()
  await expect.poll(() => state.saves.length).toBe(1)
  expect(state.saves[0].name).toBe('只改名称')
  for (const field of ['skus', 'sku_attributes', 'base_unit', 'main_unit', 'split_ratio', 'enable_split']) {
    expect(state.saves[0]).not.toHaveProperty(field)
  }
})

test('取消有改动的表单需要确认，重新打开无残留', async ({ page }) => {
  const state = await prepare(page)
  await page.goto('/spus/create')
  const name = page.getByPlaceholder(/请输入商品标题/)
  await name.fill('草稿')
  await page.locator('.header-actions').getByText('取消').click()
  await page.locator('.n-dialog').getByRole('button', { name: '继续' }).click()
  await expect(page).toHaveURL(/spus\/list$/)
  await page.getByRole('button', { name: '新建商品', exact: true }).click()
  await expect(name).toHaveValue('')
  expect(state.saves).toHaveLength(0)
})

test('拆零两单位重名时拦截，修正后可以提交', async ({ page }) => {
  await prepare(page)
  await page.goto('/spus/create')
  await page.locator('.unit-split-bar .n-switch').click()
  const split = page.getByPlaceholder('斤 / 瓶 / 包')
  await split.fill('件')
  await expect(page.getByText('主单位和拆零单位不能相同')).toBeVisible()
  await expect(page.getByRole('button', { name: '保存商品' })).toBeDisabled()
  await split.fill('瓶')
  await expect(page.locator('.sku-tr')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '保存商品' })).toBeEnabled()
})
