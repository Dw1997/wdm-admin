// 只用服务端报价、快照或录单输入做展示。数量两位、成本四位，乘积以百万分之一元累加。
type Value = number | string | null | undefined

export function formatCostPrice(value: Value) {
  return Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false })
}

const hundredths = (value: Value) => Math.round((Number(value) || 0) * 100)

export function costUnits(quantity: Value, costPrice: Value, restocked: Value = 0) {
  return (hundredths(quantity) - hundredths(restocked)) * Math.round((Number(costPrice) || 0) * 10000)
}

export function costCents(units: number) {
  return Math.round(units / 10000)
}

export function salesCents(quantity: Value, unitPrice: Value) {
  return Math.round(hundredths(quantity) * hundredths(unitPrice) / 100)
}

// 退货按原价冲减商品收入，只有退回库存才冲减成本。整单抵扣、运费单列。
export function skuProfit(quantity: Value, unitPrice: Value, costPrice: Value, returned?: Value, restocked?: Value) {
  const sales = salesCents(quantity, unitPrice) - salesCents(returned, unitPrice)
  const cost = costCents(costUnits(quantity, costPrice, restocked))
  return ((sales - cost) / 100).toFixed(2)
}
