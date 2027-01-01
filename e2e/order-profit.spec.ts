import { expect, test, type Page } from '@playwright/test'

async function openOrder(page: Page) {
  const items = [8, 0].map((restocked_quantity, index) => ({
    id: index + 1, sku_id: index + 1, spu_name: '辣椒粉', sku_spec: '散称', unit: '斤',
    quantity: 12, delivered_quantity: 10, returned_quantity: 8, restocked_quantity,
    unit_price: '18', cost_price: '12.0004', amount: '180', supplier_id: 0,
  }))
  const order = { id: 5, order_no: 'A1', version: 3, customer_id: 1, customer_name: '测试客户',
    status: 'delivered', pay_status: 'unpaid', source: 'phone_in', delivery_mode: 'local',
    total_amount: '432', delivered_amount: '360', return_status: 'partial',
    returned_amount: '288', goods_cost: '144', profit: '-72', items }
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.slice('/api/v1'.length)
    let data: unknown = { items: [], total: 0 }
    if (path.endsWith('/me')) data = { id: 1, role: 'admin', permissions: ['*'] }
    if (path === '/orders/5') data = order
    if (path.includes('approvals')) data = []
    if (path.startsWith('/skus/')) data = { id: Number(path.split('/')[2]), spu_id: 7, specs: {} }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/order-center/detail/5')
}

test('部分退货按实送数量计算 SKU 利润，报损保留成本', async ({ page }) => {
  await openOrder(page)
  await expect(page.locator('.profit-txt')).toHaveText(['¥12.00', '¥-84.00'])
  await expect(page.getByText('¥12.0004（估计）')).toHaveCount(2)
  await page.getByRole('button', { name: '编辑订单' }).click()
  await expect(page.locator('.order-edit').getByText('¥12.0004', { exact: true })).toHaveCount(2)
  await expect(page.locator('.order-edit .profit')).toHaveText(['¥12.00', '¥-84.00'])
})

test('订单图片不能遮挡工具栏，支持复制、下载和编辑模板', async ({ page }) => {
  await openOrder(page)
  const card = page.locator('.info-aside-card')
  await expect(card.locator('img')).toBeVisible()
  for (const width of [1280, 1366, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    for (const name of ['复制图片', '下载', '模板']) {
      await card.getByRole('button', { name, exact: true }).click({ trial: true, timeout: 1500 })
    }
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', {
      value: async (images: ClipboardItem[]) => {
        document.body.dataset.png = String((await images[0].getType('image/png')).size)
      },
    })
  })
  await card.getByText('复制图片', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => Number(document.body.dataset.png))).toBeGreaterThan(0)
  const download = page.waitForEvent('download')
  await card.getByText('下载', { exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
  await card.getByText('模板', { exact: true }).click()
  await expect(page.locator('.n-modal')).toBeVisible()
})
