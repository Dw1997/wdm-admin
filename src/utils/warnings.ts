// src/utils/warnings.ts - 业务警告去重与统一提示（防刷屏）
import { defineComponent, h, ref, type PropType } from 'vue'
import { useMessage, useNotification } from 'naive-ui'

/** 折叠阈值：超过该条数时默认只展示前 N 条 */
const DEFAULT_VISIBLE_COUNT = 4

export interface WarningLike {
  code?: string
  message: string
  data?: unknown
}

export function isStockWarning(w: WarningLike): boolean {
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

/** 解析缺货项的商品名与当前库存 */
export function parseStockWarning(w: WarningLike): { name: string; onHand: string | null } {
  const idx = w.message.indexOf('库存不足')
  const name = (idx >= 0 ? w.message.slice(0, idx) : w.message).trim() || w.message
  let onHand: string | null = null
  if (w.data && typeof w.data === 'object') {
    const v = (w.data as Record<string, unknown>).on_hand
    if (typeof v === 'string' && v.trim() !== '') {
      onHand = v
    } else if (typeof v === 'number') {
      onHand = String(v)
    }
  }
  if (onHand === null) {
    const m = w.message.match(/当前\s*([-\d.]+)/)
    if (m) onHand = m[1]
  }
  return { name, onHand }
}

/** 缺货行：左商品名 + 右库存胶囊标签 */
function renderStockRow(w: WarningLike) {
  const { name, onHand } = parseStockWarning(w)
  const negative = onHand !== null && Number(onHand) < 0
  const pillStyle = negative
    ? 'color: #d03050; background: rgba(208, 48, 80, 0.14);'
    : 'color: #d97706; background: rgba(240, 160, 32, 0.16);'
  return h(
    'div',
    {
      style:
        'display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: 6px; background: rgba(128, 128, 128, 0.08);',
    },
    [
      h(
        'span',
        {
          style: 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0;',
          title: name,
        },
        name,
      ),
      h(
        'span',
        {
          style: `flex-shrink: 0; font-size: 12px; font-weight: 500; padding: 1px 7px; border-radius: 999px; font-variant-numeric: tabular-nums; ${pillStyle}`,
        },
        onHand !== null ? `库存 ${onHand}` : '库存不足',
      ),
    ],
  )
}

/** 非缺货行：整行展示 message，保持统一的圆角底色与紧凑间距 */
function renderTextRow(w: WarningLike) {
  return h(
    'div',
    {
      style: 'padding: 5px 8px; border-radius: 6px; background: rgba(128, 128, 128, 0.08);',
    },
    w.message,
  )
}

/** 轻量内容组件：支持默认折叠与点击展开/收起（ref 驱动重渲染） */
const WarningListContent = defineComponent({
  name: 'WarningListContent',
  props: {
    items: { type: Array as PropType<WarningLike[]>, required: true },
    allStock: { type: Boolean, required: true },
  },
  setup(props) {
    const expanded = ref(false)
    return () => {
      const total = props.items.length
      const needCollapse = total > DEFAULT_VISIBLE_COUNT
      const hiddenCount = total - DEFAULT_VISIBLE_COUNT
      const visible = needCollapse && !expanded.value ? props.items.slice(0, DEFAULT_VISIBLE_COUNT) : props.items
      const listStyle =
        'display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.45;' +
        (expanded.value ? ' max-height: 240px; overflow-y: auto; padding-right: 4px;' : '')
      return h('div', { style: 'display: flex; flex-direction: column; gap: 4px;' }, [
        h(
          'div',
          { style: listStyle },
          visible.map((w, i) =>
            h('div', { key: i }, isStockWarning(w) ? renderStockRow(w) : renderTextRow(w)),
          ),
        ),
        needCollapse
          ? h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  expanded.value = !expanded.value
                },
                style:
                  'align-self: flex-start; margin-top: 2px; padding: 2px 4px; border: none; background: transparent; color: inherit; opacity: 0.72; font-size: 12px; cursor: pointer;',
              },
              expanded.value
                ? '收起 ▴'
                : props.allStock
                  ? `展开其余 ${hiddenCount} 个商品 ▾`
                  : `展开其余 ${hiddenCount} 项 ▾`,
            )
          : null,
      ])
    }
  },
})

/**
 * 在 setup() 同步阶段初始化，返回统一的警告提示函数。
 * 含缺货警告（哪怕 1 条）一律走右上角通知卡片；无缺货且 <= 2 条走顶部 Toast；其余批量提醒合并为一张通知卡片。
 */
export function useWarningNotifier() {
  const message = useMessage()
  const notification = useNotification()
  return function notifyWarnings(warnings?: WarningLike[] | null, title?: string): void {
    const list = dedupeWarnings(warnings)
    if (!list.length) return
    const hasStock = list.some(isStockWarning)
    if (!hasStock && list.length <= 2) {
      for (const w of list) message.warning(w.message)
      return
    }
    const allStock = list.every(isStockWarning)
    notification.warning({
      title:
        title ||
        (allStock
          ? list.length === 1
            ? '商品库存不足'
            : `共 ${list.length} 个商品库存不足`
          : `有 ${list.length} 项提醒`),
      duration: list.length > DEFAULT_VISIBLE_COUNT ? 10000 : 6000,
      keepAliveOnHover: true,
      content: () => h(WarningListContent, { items: list, allStock }),
    })
  }
}
