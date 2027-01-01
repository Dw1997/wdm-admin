import { expect, test } from '@playwright/test'

test('拉新记录显示未获奖原因，配置加载失败禁止保存', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wdm_admin_access', 'test'))
  let failed = true
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    let data: unknown = { items: [], total: 0 }
    if (path.endsWith('/auth/me')) data = { id: 1, role: 'admin', permissions: ['*'] }
    if (path.endsWith('/coupons/referral-config')) {
      if (failed) return route.abort()
      data = { enabled: false, reward_amount: '18.00', coupon_min_amount: '0', min_order_amount: '200', coupon_valid_days: 30 }
    }
    if (path.endsWith('/coupons/referral-records')) data = {
      summary: { total: 1, issued_count: 0, skipped_count: 1, issued_amount: '0.00' },
      total: 1, items: [{ id: 1, status: 'skipped', reward_amount: '10.00', skip_reason: '首单实送未满 200 元' }],
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  await page.goto('/customers/coupons')
  await page.getByText('拉新奖励设置与记录').click()
  await expect(page.getByText('首单实送未满 200 元')).toBeVisible()
  await expect(page.getByText('未获奖', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: '保存配置' })).toBeDisabled()
  await expect(page.getByText('¥10.00', { exact: true })).toHaveCount(0)
  failed = false
  await page.getByText('配置加载失败，点击重试').click()
  await expect(page.getByRole('button', { name: '保存配置' })).toBeEnabled()
  const submit = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/coupons/referral-config'))
  await page.getByRole('button', { name: '保存配置' }).click()
  expect((await submit).postDataJSON()).toEqual({
    enabled: false, reward_amount: 18, coupon_min_amount: 0, min_order_amount: 200, coupon_valid_days: 30,
  })
})
