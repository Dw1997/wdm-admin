export function resolveMessageLink(link: string | null | undefined, type?: string): string | null {
  if (link) {
    if (link === '/customers/pending') return '/customers/audit'
    const orderMatch = link.match(/^\/orders\/(\d+)$/)
    if (orderMatch) return `/order-center/detail/${orderMatch[1]}`
    if (link === '/return-orders') return '/order-center/refund'
    if (link === '/credit-applications') return '/customers/credit'
    if (link === '/customer-sku-prices' || link.startsWith('/customer-sku-prices?')) {
      const query = link.slice('/customer-sku-prices'.length)
      return `/prices/exclusive${query}`
    }
    if (link.startsWith('/')) return link
  }
  if (type === 'wx_checkout_failed' || type === 'wx_pay_success') return '/finance/payments'
  if (type === 'customer_pending_review' || type === 'customer_pending') return '/customers/audit'
  if (type === 'order_pending_approval') return '/order-center/approvals'
  return null
}
