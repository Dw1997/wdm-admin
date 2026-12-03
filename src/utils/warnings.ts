// src/utils/warnings.ts - 业务警告去重与统一提示（防刷屏）
import { h } from 'vue'
import { useMessage, useNotification } from 'naive-ui'

export interface WarningLike {
  code?: string
  message: string
  data?: unknown
}

function isStockWarning(w: WarningLike): boolean {
  return w.code === 'stock_insufficient' || w.message.includes('库存不足')
}

/**
 * 按商品/内容去重，同类同商品重复出现时保留最后一条
 * （批量送达同一商品多次扣减时，最后一条是最新库存值）。
 */
export function dedupeWarnings<T extends WarningLike>(warnings?: T[] | null): T[] {
  if (!warnings || !warnings.length) return []
  const map = new Map<string, T>()
  for (const w of warnings) {
    let key: string
    if (isStockWarning(w)) {
      let id: unknown
      if (w.data && typeof w.data === 'object') {
        const data = w.data as Record<string, unknown>
        id = data.spu_id ?? data.sku_id
      }
      if (id !== undefined && id !== null) {
        key = `stock:${id}`
      } else {
        const idx = w.message.indexOf('库存不足')
        const prefix = (idx >= 0 ? w.message.slice(0, idx) : w.message).trim()
        key = `stock:${prefix}`
      }
    } else {
      key = `${w.code || ''}:${w.message}`
    }
    map.set(key, w)
  }
  return Array.from(map.values())
}

/**
 * 在 setup() 同步阶段初始化，返回统一的警告提示函数。
 * 1~2 条走顶部 Toast，>=3 条合并为一张右上角通知卡片，避免刷屏。
 */
export function useWarningNotifier() {
  const message = useMessage()
  const notification = useNotification()
  return function notifyWarnings(warnings?: WarningLike[] | null, title?: string): void {
    const list = dedupeWarnings(warnings)
    if (!list.length) return
    if (list.length <= 2) {
      for (const w of list) message.warning(w.message)
      return
    }
    const allStock = list.every(isStockWarning)
    notification.warning({
      title: title || (allStock ? `有 ${list.length} 个商品库存不足` : `有 ${list.length} 项提醒`),
      duration: 8000,
      keepAliveOnHover: true,
      content: () =>
        h(
          'div',
          { style: 'max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; font-size: 13px; line-height: 1.5;' },
          list.map((w, i) => h('div', { key: i }, `${i + 1}. ${w.message}`)),
        ),
    })
  }
}
