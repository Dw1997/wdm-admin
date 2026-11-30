// 数量输入限制与格式化：数量最多精确到 2 位小数。

const INT_RE = /^\d*$/
const SIGNED_INT_RE = /^-?\d*$/
const DEC_RE = /^\d*(?:\.\d{0,2})?$/
const SIGNED_DEC_RE = /^-?\d*(?:\.\d{0,2})?$/

/** 供 Naive UI <n-input :allow-input> 使用：允许空串；不允许小数时只允许整数 */
export function allowQtyInput(allowDecimal = true, allowNegative = false): (value: string) => boolean {
  const re = allowDecimal
    ? (allowNegative ? SIGNED_DEC_RE : DEC_RE)
    : (allowNegative ? SIGNED_INT_RE : INT_RE)
  return (value: string) => value === '' || re.test(value)
}

/** 最多保留 2 位小数并去掉多余尾零：1.50 -> "1.5"、2.00 -> "2"、1.25 -> "1.25" */
export function formatQty(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '0'
  const num = Number(val)
  if (!Number.isFinite(num)) return '0'
  return Number(num.toFixed(2)).toString()
}
