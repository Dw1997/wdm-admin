import { useMessage } from 'naive-ui'

/** 每个收款、抵扣或退还表单独立保存一次操作，结果不明时同一请求使用原键。 */
export function useFinanceSubmit(refresh: () => Promise<void>) {
  const message = useMessage()
  let pending: { body: string; key: string } | undefined

  return async function submit<T>(payload: unknown, send: (key: string) => Promise<T>) {
    const body = JSON.stringify(payload)
    if (pending && pending.body !== body &&
        !window.confirm('上一笔结果尚未确认。请先核对支付记录，确认要作为新的一笔提交吗？')) return
    if (pending?.body !== body) {
      pending = { body, key: crypto.randomUUID?.() ?? `pay-${Date.now()}-${Math.random().toString(36).slice(2)}` }
    }
    try {
      const result = await send(pending.key)
      pending = undefined
      return result
    } catch (e: any) {
      const status = e?.response?.status
      if (!status || status >= 500 || status === 408) {
        message.warning('提交结果未确认，请核对支付记录。保持内容不变再次提交可安全重试。', { duration: 8000 })
      } else {
        pending = undefined
        if (status === 409 || status === 422 || status === 404) await refresh()
      }
    }
  }
}
