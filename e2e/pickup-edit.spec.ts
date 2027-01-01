import { expect, test } from '@playwright/test'

for (const transfer of [true, false]) {
  test(`删行保留拿货并选择${transfer ? '转入' : '不转入'}库存`, async ({ page }) => {
    const items = [11, 12].map(id => ({
      id, sku_id: id, spu_name: '八角', sku_spec: '散装', unit: '斤', quantity: '1.26',
      unit_price: '15', cost_price: '10', amount: '18.90', supplier_id: id === 11 ? 7 : 0,
      purchase_receipt_id: id === 11 ? 33 : null,
    }))
    const order = { id: 5, order_no: 'A1', version: 3, customer_id: 1, customer_name: '测试客户',
      status: 'pending', pay_status: 'unpaid', source: 'phone_in', delivery_mode: 'local',
      total_amount: '37.80', items }
    await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
    await page.route('**/api/v1/**', async route => {
      const req = route.request()
      const path = new URL(req.url()).pathname.slice('/api/v1'.length)
      let data: unknown = { items: [], total: 0 }
      if (path.endsWith('/me')) data = { id: 1, role: 'admin', permissions: ['*'] }
      if (path === '/orders/5') data = req.method() === 'PUT' ? { order, warnings: [] } : order
      if (path.includes('approvals')) data = []
      if (path.startsWith('/skus/')) data = { id: Number(path.split('/')[2]), spu_id: 7, specs: {} }
      await route.fulfill({ json: { code: 200, data } })
    })
    await page.goto('/order-center/detail/5')
    await page.getByRole('button', { name: '编辑订单' }).click()
    const remove = page.getByRole('button', { name: '删除', exact: true }).first()
    await remove.click()
    await page.getByText('取消删除', { exact: true }).click()
    await expect(page.locator('.order-edit tbody tr')).toHaveCount(2)
    await remove.click()
    await page.getByText(transfer ? '转入自有库存' : '不转入库存', { exact: true }).click()
    const saved = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/orders/5'))
    await page.getByRole('button', { name: '保存订单' }).click()
    const body = (await saved).postDataJSON()
    expect(body.removed_pickups).toEqual([{ order_item_id: 11, transfer_to_stock: transfer }])
    expect(body.items.map((i: { sku_id: number }) => i.sku_id)).toEqual([12])
  })
}
