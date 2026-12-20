<template>
  <div ref="recordPageRef" class="record-page">
    <n-card size="small">
      <template #header>
        <div class="card-header-bar">
          <span class="card-title">录单</span>
          <div v-if="customer" class="customer-summary">
            <span>客户：{{ customer.name }}</span>
            <span>等级：{{ customer.level_nickname || customer.level_code || '—' }}</span>
            <span>欠款：¥{{ account?.ar_balance || '0.00' }}</span>
            <span>额度：¥{{ customer.effective_credit_limit }}</span>
            <span v-if="Number(account?.overdue_amount || 0) > 0" class="warning">逾期：¥{{ account?.overdue_amount }}</span>
          </div>
          <div v-if="customer" class="coupon-inline">
            <span class="coupon-label">优惠券</span>
            <n-select
              v-model:value="selectedCouponId"
              :options="couponSelectOptions"
              clearable
              size="small"
              style="width: 240px"
              :placeholder="availableCoupons.length ? `可选 ${usableCouponCount} 张可用优惠券` : '该客户暂无可用优惠券'"
              :disabled="!availableCoupons.length"
            />
          </div>
        </div>
      </template>
      <div class="header-grid">
        <label>客户
          <n-select v-model:value="customerId" :options="customerOptions" filterable remote clearable
            placeholder="搜索名称、拼音或手机号" @search="searchCustomers" @update:value="changeCustomer"
            @keydown.tab="onCustomerTab" @update:show="(show: boolean) => { if (!show) customerSearchQuery = '' }" />
        </label>
        <div class="field-item trip-field">
          <div class="field-label-row">
            <span>出车趟次</span>
            <label class="delivered-inline" title="先送货后录单时打开，不排车">
              <span>已送达</span>
              <n-switch v-model:value="markDelivered" size="small" />
            </label>
          </div>
          <n-select v-model:value="routeTripId" :options="tripOptions" clearable :disabled="deliveryMode !== 'route' || markDelivered"
            :placeholder="deliveryMode !== 'route' ? '仅跟车送可选' : (markDelivered ? '已送达，不排车' : '未选则自动排车或待排车')" />
        </div>
        <label>归属业务员<n-input :value="customer?.sales_name || '—'" readonly /></label>
        <label>订单来源
          <n-select v-model:value="source" :options="[{label:'客户来电',value:'phone_in'},{label:'线路询单',value:'route_call'}]" />
        </label>
        <label>配送方式
          <n-select v-model:value="deliveryMode" :options="deliveryOptions" @update:value="changeDelivery" />
        </label>
        <label>送达时间
          <n-date-picker
            v-model:formatted-value="deliveredAt"
            type="datetime"
            value-format="yyyy-MM-dd HH:mm"
            clearable
            :disabled="!markDelivered"
            :placeholder="markDelivered ? '选择送达时间' : '未送达'"
          />
        </label>
      </div>
      <div v-if="deliveryMode === 'freight'" class="dispatch-row">
        <label class="dispatch-field line-field">物流线路
          <n-select v-model:value="freightLineId" size="small" :options="freightOptions" clearable :disabled="markDelivered"
            :placeholder="markDelivered ? '已送达，不排批次' : '按客户送货乡镇匹配'" @update:value="onFreightLineChange" />
        </label>
        <label class="dispatch-field date-field">发运日期<n-date-picker v-model:formatted-value="shipDate" type="date" value-format="yyyy-MM-dd" size="small" :disabled="markDelivered" /></label>
        <label class="dispatch-field mode-field">运费承担
          <n-select v-model:value="freightMode" size="small" :options="freightModeOptions" />
        </label>
        <label class="dispatch-field cost-field">预计运费<n-input v-model:value="freightCost" size="small" placeholder="留空按 0 元" /></label>
        <span v-if="!markDelivered && !freightOptions.length" class="hint warning">该客户送货乡镇没有物流线路覆盖，不能发物流。</span>
        <span v-else-if="!markDelivered" class="hint">未填运费表示店家不出运费，按 0 元计算。</span>
      </div>
    </n-card>

    <n-card class="product-card" size="small">
      <template #header>
        <div class="product-header-bar">
          <span class="card-title">商品明细</span>
          <div v-if="frequentSkus.length" class="frequent-inline">
            <span class="frequent-label">常购</span>
            <div class="frequent-scroll">
              <n-button
                v-for="item in frequentSkus"
                :key="item.sku_id"
                size="tiny"
                secondary
                @click="addFrequent(item.sku_id)"
              >
                {{ item.spu_name }} {{ item.sku_spec }}
              </n-button>
            </div>
          </div>
        </div>
      </template>
      <div ref="tableWrapRef" class="table-wrap" @focusin="onTableFocusIn">
        <table>
          <thead><tr><th class="index-col">序号</th><th class="product-cell">商品（直接输入）</th><th class="sku-cell">规格</th><th class="num-cell">数量</th><th class="price-cell">售价</th><th class="money-cell"><n-tooltip trigger="hover"><template #trigger><span class="th-with-tip">成本价<span class="th-tip-badge">?</span></span></template>修改后更新全局成本</n-tooltip></th><th class="supplier-cell">
              <div class="th-supplier">
                <span>本次拿货供应商</span>
                <n-popover v-model:show="batchSupplierOpen" trigger="click" placement="bottom-end">
                  <template #trigger>
                    <n-button size="tiny" text type="primary" tabindex="-1">改全部</n-button>
                  </template>
                  <div class="batch-supplier-pop">
                    <n-select :value="null" :options="supplierOptions" size="small" filterable :filter="pinyinSelectFilter" placeholder="选择供应商应用到全部" @update:value="applySupplierToAll" />
                  </div>
                </n-popover>
              </div>
            </th><th class="money-cell">金额</th><th class="money-cell">SKU 利润</th><th class="op-cell">操作</th></tr></thead>
          <tbody>
            <tr v-for="(row, index) in rows" :key="row.key">
              <td class="index-col">{{ index + 1 }}</td>
              <td class="product-cell">
                <n-select v-model:value="row.spuId" :options="productOptions" :fallback-option="fallbackProductOption" filterable remote clearable
                  :ref="(el) => setRowRef(productSelectRefs, row.key, el)"
                  placeholder="名称 / 拼音 / 条码" @focus="(e: FocusEvent) => onProductFocus(e, row)"
                  @search="(keyword: string) => searchProducts(keyword, row)"
                  @update:value="(value: number | null) => chooseProduct(row, value)" @keydown.tab="(e: KeyboardEvent) => onProductTab(e, row)"
                  @update:show="(show: boolean) => { if (!show) productSearchQuery = '' }" />
              </td>
              <td class="sku-cell"><n-select v-model:value="row.skuId" :ref="(el) => setRowRef(skuSelectRefs, row.key, el)"
                :options="row.skus.map(s => ({label: skuName(s), value: s.id}))"
                :disabled="!row.spuId" @update:value="() => { normalizeRowQty(row); quoteRows([row]) }" /></td>
              <td class="num-cell">
                <n-input v-model:value="row.quantity" :ref="(el) => setRowRef(qtyInputRefs, row.key, el)" :disabled="!row.skuId" :allow-input="allowQtyInput(rowAllowDecimal(row))" @blur="() => quoteRows([row])" @keyup.enter="focusNext(index)">
                  <template v-if="row.skuId" #suffix>
                    <span class="input-hint" :class="{ warning: Number(row.stockAvailable || 0) < Number(row.quantity) }">库存 {{ row.stockAvailable != null ? formatQty(row.stockAvailable) : '—' }}</span>
                  </template>
                </n-input>
              </td>
              <td class="price-cell">
                <div class="price-inline">
                  <n-input v-model:value="row.unitPrice" :disabled="!row.skuId" :allow-input="allowQtyInput(true)" @blur="confirmPrice(row)">
                    <template v-if="row.skuId" #suffix>
                      <span class="input-hint">{{ row.manual ? '手改' : priceSourceLabel(row.priceSource) }}</span>
                    </template>
                  </n-input>
                  <n-checkbox v-if="row.manual" v-model:checked="row.savePrice" size="small" class="save-price-check">以后也按此价</n-checkbox>
                </div>
              </td>
              <td class="money-cell"><n-input v-model:value="row.costPrice" :disabled="!row.skuId" :allow-input="allowQtyInput(true)" @blur="confirmCost(row)" /></td>
              <td class="supplier-cell"><n-select v-model:value="row.supplierId" :options="supplierOptions" :disabled="!row.skuId" filterable :filter="pinyinSelectFilter" placeholder="选择供应商" /></td>
              <td class="money-cell text-cell">¥{{ lineAmount(row) }}</td><td class="money-cell text-cell">¥{{ lineProfit(row) }}</td>
              <td class="op-cell"><n-button v-if="row.skuId" text type="error" @click="removeRow(index)">删除</n-button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </n-card>
    <div class="action-bar">
      <label class="remark">备注<n-input v-model:value="remark" size="small" placeholder="送货说明" /></label>
      <template v-if="markDelivered">
        <label class="pay">本次收款<n-input v-model:value="payAmount" size="small" placeholder="留空挂应收" /></label>
        <label class="pay">方式<n-select v-model:value="payMethod" :options="paymentMethods" size="small" /></label>
      </template>
      <div class="totals">
        <span>货款 ¥{{ goodsTotal }}</span>
        <span v-if="couponDeductNum > 0" style="color: #d03050">优惠券 −¥{{ couponDeduct }}</span>
        <span v-if="couponDeductNum > 0">应收 ¥{{ netReceivable }}</span>
        <span>商品成本 ¥{{ goodsCost }}</span>
        <span>预计运费 ¥{{ sellerFreight }}</span><strong>预计总利润 ¥{{ totalProfit }}</strong>
      </div>
      <div class="footer">
        <n-checkbox v-model:checked="confirmPurchases" size="small" class="confirm-purchase-check" title="仅确认外部供应商（挂账）商品，自己进货自动跳过">保存时确认拿货</n-checkbox>
        <n-button :loading="saving" @click="save('stay')">保存</n-button>
        <n-button secondary type="primary" :loading="saving" @click="save('detail')">保存并查看详情</n-button>
        <n-button type="primary" :loading="saving" @click="save('next')">保存并录下一单</n-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { pinyinSelectFilter } from '@/utils/pinyin'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import dayjs from 'dayjs'
import type { InputInst, SelectInst } from 'naive-ui'
import { adminCustomerApi, couponApi, deliveryApi, fetchAllPages, orderApi, priceApi, productApi, vendorApi } from '@/api'
import { allowQtyInput, formatQty } from '@/utils/quantity'
import { useWarningNotifier } from '@/utils/warnings'
import type { AdminCustomer, AvailableCoupon, CustomerAccount, FrequentSku, PriceQuoteItem, ProductSKU, ProductSPU, RecordUpcomingTrips, RecordOrderPayload } from '@/types'

type DeliveryMode = 'route' | 'freight' | 'local'
type FreightMode = 'deduct' | 'store_paid' | 'customer_paid'
interface Row {
  key: number; spuId: number | null; skuId: number | null; skus: ProductSKU[]; quantity: string
  unitPrice: string; quotedPrice: string; costPrice: string; quotedCost: string
  priceSource: string; minPrice: string; manual: boolean; savePrice: boolean
  stockAvailable: string | null
  supplierId: number
}

const message = useMessage()
const notifyWarnings = useWarningNotifier()
const route = useRoute()
const router = useRouter()
const customerId = ref<number | null>(null)
const customers = ref<AdminCustomer[]>([])
const customerSearchQuery = ref('')
const customerSearchResults = ref<AdminCustomer[]>([])
let customerSearchPromise: Promise<void> | null = null
let customerSearchToken = 0
let customerDebounceTimer: ReturnType<typeof setTimeout> | null = null
let customerPendingKeyword: string | null = null
const account = ref<CustomerAccount | null>(null)
const source = ref<'phone_in' | 'route_call'>('phone_in')
const deliveryMode = ref<DeliveryMode>('route')
const upcoming = ref<RecordUpcomingTrips | null>(null)
const routeTripId = ref<number | null>(null)
const freightLineId = ref<number | null>(null)
const shipDate = ref<string | null>(null)
const freightMode = ref<FreightMode>('deduct')
const freightCost = ref('')
const markDelivered = ref(true)
const deliveredAt = ref<string | null>(dayjs().format('YYYY-MM-DD HH:mm'))
const payAmount = ref('')
const payMethod = ref<'wechat' | 'alipay' | 'cash' | 'other'>('cash')
const paymentMethods = [{ label: '现金', value: 'cash' }, { label: '微信', value: 'wechat' }, { label: '支付宝', value: 'alipay' }, { label: '其他', value: 'other' }]
watch(markDelivered, (on) => {
  if (on) deliveredAt.value = dayjs().format('YYYY-MM-DD HH:mm')
})
const remark = ref('')
const confirmPurchases = ref(false)
const productSearchQuery = ref('')
const productSearchResults = ref<ProductSPU[]>([])
let productSearchPromise: Promise<void> | null = null
let productDebounceTimer: ReturnType<typeof setTimeout> | null = null
let productPendingKeyword: string | null = null
// 仅缓存 SPU 基础信息与 SKU 规格元数据；价格和库存始终实时向服务端报价，绝不读取缓存里的价格字段
const spuCache = reactive(new Map<number, ProductSPU>())
const spuSkusCache = new Map<number, ProductSKU[]>()
const skuToSpuCache = new Map<number, number>()
const SEARCH_DEBOUNCE_MS = 180
const suppliers = ref<{ id: number; name: string }[]>([])
const supplierOptions = computed(() => [{ label: '自己进货', value: 0 }, ...suppliers.value.map(v => ({ label: v.name, value: v.id }))])
const batchSupplierOpen = ref(false)
const frequentSkus = ref<FrequentSku[]>([])
const tableWrapRef = ref<HTMLElement | null>(null)
const recordPageRef = ref<HTMLElement | null>(null)
const productSelectRefs = new Map<number, SelectInst>()
const skuSelectRefs = new Map<number, SelectInst>()
const qtyInputRefs = new Map<number, InputInst>()
function setRowRef<T extends SelectInst | InputInst>(map: Map<number, T>, key: number, el: unknown) {
  if (el == null) map.delete(key)
  else map.set(key, el as T)
}
let rowKey = 0
const blank = (): Row => ({ key: ++rowKey, spuId: null, skuId: null, skus: [], quantity: '1', unitPrice: '', quotedPrice: '', costPrice: '', quotedCost: '', priceSource: '', minPrice: '', manual: false, savePrice: false, stockAvailable: null, supplierId: 0 })
const rows = ref<Row[]>([blank()])
const saving = ref(false)
const customer = computed(() => customers.value.find(c => c.id === customerId.value))
const customerOptions = computed(() => customers.value.map(c => ({ label: `${c.name} ${c.phone || ''}`, value: c.id })))
const productOptions = computed(() => productSearchResults.value.map(p => ({ label: p.name, value: p.id })))
function fallbackProductOption(value: string | number) {
  const spu = spuCache.get(Number(value))
  return { label: spu ? spu.name : String(value), value }
}
const deliveryOptions = [{ label: '开车自送（跟车送）', value: 'route' }, { label: '发物流', value: 'freight' }, { label: '城区自送', value: 'local' }]
const freightModeOptions = [{ label: '运费从货款扣', value: 'deduct' }, { label: '店家承担', value: 'store_paid' }, { label: '客户到付', value: 'customer_paid' }]
const tripOptions = computed(() => upcoming.value?.trips.map(t => ({ label: `${t.trip_date} ${t.name || ''}`, value: t.trip_id })) || [])
const selectedTrip = computed(() => upcoming.value?.trips.find(t => t.trip_id === routeTripId.value))
const freightOptions = computed(() => (upcoming.value?.freight_lines || []).map(option => ({
  label: `${option.line_name} · ${option.depart_time}${option.schedule_label ? ` ${option.schedule_label}` : ''}${option.cutoff_passed ? '（次日）' : ''}`,
  value: option.line_id,
})))
const selectedFreight = computed(() => upcoming.value?.freight_lines.find(option => option.line_id === freightLineId.value) || null)
function onFreightLineChange() {
  shipDate.value = selectedFreight.value?.ship_date || null
}
const activeRows = computed(() => rows.value.filter(r => r.skuId))
const decimal = (value: string) => Number(value) || 0
const money = (value: number) => value.toFixed(2)
const lineAmount = (row: Row) => money(decimal(row.quantity) * decimal(row.unitPrice))
const lineProfit = (row: Row) => money(decimal(row.quantity) * (decimal(row.unitPrice) - decimal(row.costPrice)))
const goodsTotal = computed(() => money(activeRows.value.reduce((sum, row) => sum + decimal(lineAmount(row)), 0)))
const availableCoupons = ref<AvailableCoupon[]>([])
const selectedCouponId = ref<number | null>(null)
const couponSelectOptions = computed(() => {
  const total = decimal(goodsTotal.value)
  return availableCoupons.value.map(c => {
    const threshold = Number(c.min_order_amount || 0)
    const usable = total >= threshold
    const diff = Math.max(0, threshold - total).toFixed(2)
    return {
      label: `${c.name}（减¥${Number(c.amount).toFixed(2)}${threshold > 0 ? `，满¥${threshold.toFixed(0)}` : '，无门槛'}${usable ? '' : ` · 差¥${diff}`}）`,
      value: c.id,
      disabled: !usable,
    }
  })
})
const usableCouponCount = computed(() => couponSelectOptions.value.filter(o => !o.disabled).length)
const selectedCoupon = computed(() => availableCoupons.value.find(c => c.id === selectedCouponId.value) || null)
const couponDeductNum = computed(() => {
  if (!selectedCoupon.value) return 0
  const total = decimal(goodsTotal.value)
  if (total < Number(selectedCoupon.value.min_order_amount || 0)) return 0
  return Math.min(Number(selectedCoupon.value.amount || 0), total)
})
const couponDeduct = computed(() => money(couponDeductNum.value))
const netReceivable = computed(() => money(Math.max(0, decimal(goodsTotal.value) - couponDeductNum.value)))
watch(goodsTotal, () => {
  if (selectedCouponId.value && selectedCoupon.value) {
    if (decimal(goodsTotal.value) < Number(selectedCoupon.value.min_order_amount || 0)) {
      selectedCouponId.value = null
    }
  }
})
const goodsCost = computed(() => money(activeRows.value.reduce((sum, row) => sum + decimal(row.quantity) * decimal(row.costPrice), 0)))
const sellerFreight = computed(() => deliveryMode.value === 'freight' && freightMode.value !== 'customer_paid' ? money(decimal(freightCost.value)) : '0.00')
const totalProfit = computed(() => money(decimal(goodsTotal.value) - couponDeductNum.value - decimal(goodsCost.value) - decimal(sellerFreight.value)))
const skuName = (sku: ProductSKU) => Object.values(sku.specs || {}).join(' / ') || sku.base_unit || `SKU ${sku.id}`
const priceSourceLabel = (source: string) => ({ contract: '客户专属价', level: '等级价', suggested: '建议价' }[source] || '服务端报价')
// 当前行选中 SKU 是否允许小数；未选 SKU 时默认允许，避免误拦输入
function rowAllowDecimal(row: Row): boolean {
  if (!row.skuId) return true
  const sku = row.skus.find(s => s.id === row.skuId)
  return sku ? sku.allow_decimal !== false : true
}
// 切换到整数规格时，若数量含小数则取整（无效值重置为 1）
function normalizeRowQty(row: Row) {
  if (rowAllowDecimal(row) || !row.quantity.includes('.')) return
  const whole = Math.floor(Number(row.quantity))
  row.quantity = whole > 0 ? String(whole) : '1'
}

function clearCustomerDebounce() {
  if (customerDebounceTimer !== null) { clearTimeout(customerDebounceTimer); customerDebounceTimer = null }
  customerPendingKeyword = null
}
function runCustomerSearch(keyword: string): Promise<void> {
  const token = ++customerSearchToken
  const task = (async () => {
    try {
      const selected = customer.value
      const found = await adminCustomerApi.list({ keyword: keyword || undefined, status: 'active', page_size: 20 })
      if (token !== customerSearchToken) return
      customerSearchResults.value = found
      customers.value = selected && !found.some(c => c.id === selected.id) ? [selected, ...found] : found
    }
    catch { /* 请求层提示 */ }
  })()
  customerSearchPromise = task
  void task.finally(() => { if (customerSearchPromise === task) customerSearchPromise = null })
  return task
}
// Tab 秒按：若仍在防抖等待，取消定时器立刻查询，避免多等 180ms
function flushCustomerSearch(): Promise<void> | null {
  if (customerDebounceTimer === null || customerPendingKeyword === null) return null
  const keyword = customerPendingKeyword
  clearCustomerDebounce()
  return runCustomerSearch(keyword)
}
function searchCustomers(keyword: string): Promise<void> {
  customerSearchQuery.value = keyword
  clearCustomerDebounce()
  if (!keyword.trim()) return runCustomerSearch(keyword)
  customerPendingKeyword = keyword
  customerDebounceTimer = setTimeout(() => {
    customerDebounceTimer = null
    const pending = customerPendingKeyword
    customerPendingKeyword = null
    if (pending !== null) void runCustomerSearch(pending)
  }, SEARCH_DEBOUNCE_MS)
  return Promise.resolve()
}
async function changeCustomer(id: number | null) {
  account.value = null; upcoming.value = null; routeTripId.value = null; frequentSkus.value = []
  availableCoupons.value = []; selectedCouponId.value = null
  if (!id) return
  try {
    const [detail, balance, trips, frequent, couponRes] = await Promise.all([
      adminCustomerApi.get(id),
      adminCustomerApi.account(id),
      deliveryApi.upcomingTrips(id),
      deliveryApi.frequentSkus(id),
      couponApi.customerAvailable(id, goodsTotal.value).catch(() => ({ items: [], recommended_coupon_id: null })),
    ])
    customers.value = [detail, ...customers.value.filter(c => c.id !== id)]
    account.value = balance; upcoming.value = trips
    frequentSkus.value = frequent
    availableCoupons.value = couponRes.items || []
    deliveryMode.value = detail.default_delivery_mode || 'route'
    routeTripId.value = trips.trips.find(t => t.is_default)?.trip_id || null
    freightLineId.value = trips.freight?.line_id || null
    shipDate.value = trips.freight?.ship_date || null
    freightMode.value = detail.default_freight_mode || 'deduct'
    if (deliveryMode.value === 'route' && !markDelivered.value) notifyTripStatus()
    await quoteRows()
  } catch { /* 请求层提示 */ }
}
async function onCustomerTab(e: KeyboardEvent) {
  if (e.shiftKey) return
  const hasQuery = customerSearchQuery.value.trim().length > 0
  if (!hasQuery && customerId.value != null) return
  e.preventDefault()
  const flushed = flushCustomerSearch()
  if (flushed) await flushed
  else if (customerSearchPromise) await customerSearchPromise
  const target = customerSearchResults.value[0] || (!hasQuery ? customers.value[0] : undefined)
  if (target && target.id !== customerId.value) {
    customerSearchQuery.value = ''
    customerId.value = target.id
    void changeCustomer(target.id)
  }
  const el = e.target as HTMLElement | null
  el?.blur()
  focusNextField(el)
}
function changeDelivery() {
  if (deliveryMode.value === 'route') routeTripId.value = upcoming.value?.trips.find(t => t.is_default)?.trip_id || null
  if (deliveryMode.value === 'freight') {
    freightLineId.value = upcoming.value?.freight?.line_id || null
    shipDate.value = upcoming.value?.freight?.ship_date || null
  }
  if (deliveryMode.value === 'route' && !markDelivered.value) notifyTripStatus()
}
function notifyTripStatus() {
  if (!tripOptions.value.length) { message.info('当前没有候选趟次，订单将进入待排车'); return }
  if (selectedTrip.value && !selectedTrip.value.within_pool_days) message.warning(`该趟次超过 ${upcoming.value?.pool_max_days} 天，可改发物流`)
}
function clearProductDebounce() {
  if (productDebounceTimer !== null) { clearTimeout(productDebounceTimer); productDebounceTimer = null }
  productPendingKeyword = null
}
let searchToken = 0
async function runProductSearch(keyword: string, row?: Row): Promise<void> {
  const token = ++searchToken
  const task = (async () => {
    if (row && /^\d{8,}$/.test(keyword)) {
      try {
        const sku = await productApi.skuByBarcode(keyword)
        if (token !== searchToken) return
        const spu = await getSpuCached(sku.spu_id)
        await chooseProduct(row, spu.id)
        if (token !== searchToken) return
        skuToSpuCache.set(sku.id, spu.id)
        row.skuId = sku.id
        normalizeRowQty(row)
        await quoteRows([row])
        return
      } catch { /* 条码尚未输入完整时继续普通搜索 */ }
    }
    try {
      const result = await productApi.spusPage({ keyword: keyword || undefined, page_size: 20 })
      if (token !== searchToken) return
      for (const spu of result.items) spuCache.set(spu.id, spu)
      productSearchResults.value = result.items
    }
    catch { /* 请求层提示 */ }
  })()
  productSearchPromise = task
  try { await task } finally { if (productSearchPromise === task) productSearchPromise = null }
}
// Tab 秒按：若仍在防抖等待，取消定时器立刻查询
function flushProductSearch(row: Row): Promise<void> | null {
  if (productDebounceTimer === null || productPendingKeyword === null) return null
  const keyword = productPendingKeyword
  clearProductDebounce()
  return runProductSearch(keyword, row)
}
function searchProducts(keyword: string, row?: Row): Promise<void> {
  productSearchQuery.value = keyword
  clearProductDebounce()
  // 8 位及以上纯数字条码扫码即查；空关键词（初始化/清空）也立即查询
  if ((row && /^\d{8,}$/.test(keyword)) || !keyword.trim()) return runProductSearch(keyword, row)
  productPendingKeyword = keyword
  productDebounceTimer = setTimeout(() => {
    productDebounceTimer = null
    const pending = productPendingKeyword
    productPendingKeyword = null
    if (pending !== null) void runProductSearch(pending, row)
  }, SEARCH_DEBOUNCE_MS)
  return Promise.resolve()
}
async function getSpuCached(id: number): Promise<ProductSPU> {
  const cached = spuCache.get(id)
  if (cached) return cached
  const spu = await productApi.spu(id)
  spuCache.set(id, spu)
  return spu
}
async function getSpuSkusCached(id: number): Promise<ProductSKU[]> {
  const cached = spuSkusCache.get(id)
  if (cached) return cached
  const skus = (await productApi.skus(id)).filter(s => s.is_enabled !== false)
  spuSkusCache.set(id, skus)
  for (const sku of skus) skuToSpuCache.set(sku.id, id)
  return skus
}
async function chooseProduct(row: Row, id: number | null) {
  row.skuId = null; row.skus = []; row.supplierId = 0
  if (!id) return
  try {
    const [spu, skus] = await Promise.all([getSpuCached(id), getSpuSkusCached(id)])
    row.supplierId = spu.supplier_id || 0
    row.skus = skus
    row.skuId = skus[0]?.id || null
    if (!row.skuId) { message.warning('该商品没有可售规格'); return }
    normalizeRowQty(row)
    const addedBlank = rows.value.at(-1) === row
    if (addedBlank) rows.value.push(blank())
    await quoteRows([row])
    if (addedBlank) {
      await nextTick()
      scrollTableToBottom()
    }
  } catch { /* 请求层提示 */ }
}
async function onProductTab(e: KeyboardEvent, row: Row) {
  if (e.shiftKey) return
  const hasQuery = productSearchQuery.value.trim().length > 0
  if (!hasQuery && row.spuId != null) return
  e.preventDefault()
  const flushed = flushProductSearch(row)
  if (flushed) await flushed
  else if (productSearchPromise) await productSearchPromise
  const target = productSearchResults.value[0]
  if (!target) {
    focusNextField(e.target as HTMLElement | null)
    return
  }
  productSearchQuery.value = ''
  const el = e.target as HTMLElement | null
  el?.blur()
  row.spuId = target.id
  await chooseProduct(row, target.id)
  await nextTick()
  if (row.skus.length > 1) {
    skuSelectRefs.get(row.key)?.focus()
  } else if (row.skuId) {
    const qtyEl = qtyInputRefs.get(row.key)
    qtyEl?.focus()
    qtyEl?.select()
  } else {
    focusNextField(el)
  }
}
async function addFrequent(skuId: number) {
  try {
    let spuId = skuToSpuCache.get(skuId)
    if (spuId == null) {
      const sku = await productApi.sku(skuId)
      spuId = sku.spu_id
      skuToSpuCache.set(skuId, spuId)
    }
    const [spu, skus] = await Promise.all([getSpuCached(spuId), getSpuSkusCached(spuId)])
    const row = rows.value.find(r => !r.skuId) || blank()
    if (!rows.value.includes(row)) rows.value.push(row)
    row.spuId = spu.id
    row.supplierId = spu.supplier_id || 0
    row.skus = skus
    row.skuId = skuId
    row.quantity = '1'
    if (rows.value.at(-1) === row) rows.value.push(blank())
    await quoteRows([row])
    await nextTick()
    if (tableWrapRef.value) tableWrapRef.value.scrollTop = tableWrapRef.value.scrollHeight
  } catch { /* 请求层提示 */ }
}
let quoteToken = 0
function applyQuote(row: Row, quote: PriceQuoteItem) {
  row.quotedPrice = quote.unit_price; row.minPrice = quote.min_price || '0'; row.priceSource = quote.price_source || ''
  row.quotedCost = formatQty(quote.cost_price ?? '0'); row.costPrice = row.quotedCost
  row.stockAvailable = quote.stock_available
  if (!row.manual) row.unitPrice = quote.unit_price
}
// 不传 targetRows 为整表报价（按 token 丢弃过期结果）；传入则只报这些行并只更新它们，
// 单行报价不使用全局 token，避免快速点两个常购商品时互相丢弃结果
async function quoteRows(targetRows?: Row[]) {
  const cid = customerId.value
  if (!cid) return
  const targets = (targetRows ? targetRows.filter(r => r.skuId) : activeRows.value)
  if (!targets.length) return
  const items = targets.map(r => ({ row: r, skuId: r.skuId!, quantity: r.quantity || '1' }))
  if (targetRows) {
    try {
      const result = await priceApi.quote({ customer_id: cid, items: items.map(i => ({ sku_id: i.skuId, quantity: i.quantity })) })
      if (customerId.value !== cid) return
      const bySku = new Map<number, PriceQuoteItem>(result.items.map(item => [item.sku_id, item]))
      for (const { row, skuId } of items) {
        if (row.skuId !== skuId) continue
        const quote = bySku.get(skuId)
        if (quote) applyQuote(row, quote)
      }
    } catch { /* 请求层提示 */ }
    return
  }
  const token = ++quoteToken
  try {
    const result = await priceApi.quote({ customer_id: cid, items: items.map(i => ({ sku_id: i.skuId, quantity: i.quantity })) })
    if (token !== quoteToken || customerId.value !== cid) return
    const bySku = new Map<number, PriceQuoteItem>(result.items.map(item => [item.sku_id, item]))
    for (const { row, skuId } of items) {
      if (row.skuId !== skuId) continue
      const quote = bySku.get(skuId)
      if (quote) applyQuote(row, quote)
    }
  } catch { /* 请求层提示 */ }
}
function confirmPrice(row: Row) {
  if (!row.skuId || row.unitPrice === row.quotedPrice) { row.manual = false; row.savePrice = false; return }
  if (decimal(row.unitPrice) < decimal(row.minPrice)) { message.error(`售价不能低于最低售价 ¥${row.minPrice}`); row.unitPrice = row.quotedPrice; return }
  row.manual = true
}
async function confirmCost(row: Row) {
  if (!row.skuId || row.costPrice === row.quotedCost) return
  if (decimal(row.costPrice) < 0) { row.costPrice = row.quotedCost; return }
  try { await productApi.updateSku(row.skuId, { cost_price: decimal(row.costPrice) }); message.success('全局成本已更新'); await quoteRows([row]) }
  catch { row.costPrice = row.quotedCost }
}
function removeRow(index: number) { rows.value.splice(index, 1); if (!rows.value.length || rows.value.at(-1)?.skuId) rows.value.push(blank()) }
function applySupplierToAll(supplierId: number | null) {
  if (supplierId == null) return
  const targets = rows.value.filter(r => r.skuId != null)
  batchSupplierOpen.value = false
  if (!targets.length) { message.warning('请先录入商品'); return }
  for (const row of targets) row.supplierId = supplierId
  const label = supplierOptions.value.find(o => o.value === supplierId)?.label || ''
  message.success(`已将 ${targets.length} 行商品的拿货供应商改为「${label}」`)
}
function scrollTableToBottom() {
  const wrap = tableWrapRef.value
  if (wrap) wrap.scrollTop = wrap.scrollHeight
}
function ensureRowVisible(tr: HTMLElement | null) {
  const wrap = tableWrapRef.value
  if (!wrap || !tr) return
  const thead = wrap.querySelector('thead')
  const headH = thead ? thead.getBoundingClientRect().height : 0
  const wrapRect = wrap.getBoundingClientRect()
  const rowRect = tr.getBoundingClientRect()
  if (rowRect.bottom > wrapRect.bottom) {
    wrap.scrollTop += rowRect.bottom - wrapRect.bottom + 8
  } else if (rowRect.top < wrapRect.top + headH) {
    wrap.scrollTop -= (wrapRect.top + headH) - rowRect.top + 8
  }
}
function onTableFocusIn(e: FocusEvent) {
  const target = e.target as HTMLElement | null
  const tr = target?.closest('tbody tr') as HTMLElement | null
  if (tr) ensureRowVisible(tr)
}
function onProductFocus(e: FocusEvent, row: Row) {
  if (e.target instanceof HTMLInputElement) return
  const target = e.target as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (target && related && target.contains(related)) return
  productSelectRefs.get(row.key)?.focusInput()
}
async function focusNext(index: number) {
  if (index === rows.value.length - 1) rows.value.push(blank())
  await nextTick()
  const nextIndex = index + 1
  const nextRow = rows.value[nextIndex]
  if (nextRow) {
    if (nextIndex === rows.value.length - 1) {
      scrollTableToBottom()
    } else {
      const tr = tableWrapRef.value?.querySelectorAll<HTMLElement>('tbody tr')[nextIndex] || null
      ensureRowVisible(tr)
    }
    productSelectRefs.get(nextRow.key)?.focusInput()
  }
}
function focusNextField(current: HTMLElement | null) {
  const root = recordPageRef.value
  if (!root) return
  const controls = Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]):not([readonly]):not([type="hidden"]), [tabindex="0"]:not([aria-disabled="true"])'))
    .filter(el => el.offsetParent !== null)
  if (!controls.length) return
  if (!current) { controls[0].focus(); return }
  const idx = controls.indexOf(current)
  const next = idx >= 0
    ? controls[idx + 1]
    : controls.find(el => (current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
  next?.focus()
}

async function save(mode: 'stay' | 'detail' | 'next') {
  if (!customerId.value) { message.warning('请先选择客户'); return }
  if (!activeRows.value.length) { message.warning('请先录入商品'); return }
  if (activeRows.value.some(r => decimal(r.quantity) <= 0)) { message.warning('商品数量必须大于 0'); return }
  if (activeRows.value.some(r => !rowAllowDecimal(r) && !Number.isInteger(decimal(r.quantity)))) { message.warning('该商品数量必须为整数'); return }
  if (!markDelivered.value && deliveryMode.value === 'freight' && !freightLineId.value) { message.warning('该客户送货乡镇没有物流线路覆盖，不能发物流'); return }
  let deliveredIso: string | undefined
  if (markDelivered.value) {
    if (!deliveredAt.value) { message.warning('请选择送达时间'); return }
    const at = dayjs(deliveredAt.value)
    if (at.isAfter(dayjs())) { message.warning('送达时间不能晚于当前时间'); return }
    deliveredIso = at.toISOString()
    if (payAmount.value && (!/^\d+(?:\.\d{1,2})?$/.test(payAmount.value) || Number(payAmount.value) > Number(netReceivable.value))) {
      message.warning('收款金额不能超过应收合计'); return
    }
  }
  let mergeInto: number | null = null
  const existing = !markDelivered.value && upcoming.value?.existing_orders.find(o => deliveryMode.value === 'route'
    ? !!routeTripId.value && o.trip_id === routeTripId.value
    : deliveryMode.value === 'freight' && !!shipDate.value && o.ship_date === shipDate.value && o.freight_line_id === freightLineId.value)
  if (existing && window.confirm(`客户在同一${deliveryMode.value === 'route' ? '趟次' : '物流批次'}已有待配送订单 ${existing.order_no}。确定合并？取消则新建订单。${deliveryMode.value === 'freight' ? '合并时预计运费会累加。' : ''}`)) mergeInto = existing.order_id
  const payload: RecordOrderPayload = {
    customer_id: customerId.value, source: source.value, delivery_mode: deliveryMode.value,
    items: activeRows.value.map(r => ({ sku_id: r.skuId!, quantity: r.quantity, supplier_id: r.supplierId, ...(r.manual ? { unit_price: r.unitPrice } : {}), save_as_customer_price: r.manual && r.savePrice })),
    remark: remark.value,
  }
  if (confirmPurchases.value) payload.confirm_purchases = true
  if (markDelivered.value) {
    payload.mark_delivered = true
    payload.delivered_at = deliveredIso
    if (payAmount.value) payload.payment = { method: payMethod.value, amount: payAmount.value }
  }
  if (mergeInto) payload.merge_into_order_id = mergeInto
  else if (selectedCouponId.value) payload.customer_coupon_id = selectedCouponId.value
  if (!markDelivered.value && deliveryMode.value === 'route') payload.route_trip_id = routeTripId.value
  if (deliveryMode.value === 'freight') {
    if (!markDelivered.value) {
      payload.freight_line_id = freightLineId.value
      payload.ship_date = shipDate.value
    }
    payload.freight_mode = freightMode.value; payload.freight_cost = freightCost.value || '0'
  }
  saving.value = true
  try {
    const result = await orderApi.recordCreate(payload)
    message.success(`订单 ${result.order.order_no} 已保存${markDelivered.value ? '并记送达' : ''}${confirmPurchases.value ? '并确认拿货' : ''}`)
    const changed = activeRows.value.some(row => result.order.items.some(item => item.sku_id === row.skuId
      && (Number(item.cost_price) !== Number(row.costPrice) || (!row.manual && Number(item.unit_price) !== Number(row.unitPrice)))))
    if (changed) message.warning('保存时成本或报价已变化，请查看订单明细中的最终快照。')
    notifyWarnings(result.warnings)
    if (mode === 'detail') {
      await router.push(`/order-center/detail/${result.order.id}`)
    } else if (mode === 'next') {
      rows.value = [blank()]; remark.value = ''; freightCost.value = ''; payAmount.value = ''; deliveredAt.value = dayjs().format('YYYY-MM-DD HH:mm'); await changeCustomer(customerId.value)
    }
  } catch { /* 请求层提示 */ }
  finally { saving.value = false }
}
onMounted(async () => {
  await Promise.all([
    searchCustomers(''),
    searchProducts(''),
    fetchAllPages(page => vendorApi.list({ page, page_size: 20 })).then(v => { suppliers.value = v }),
  ])
  // 从询单清单进入：带客户、趟次和来源“线路询单”
  const queryCustomer = Number(route.query.customer_id)
  if (queryCustomer) {
    if (!customers.value.some(c => c.id === queryCustomer)) {
      try {
        const detail = await adminCustomerApi.get(queryCustomer)
        customers.value = [detail, ...customers.value]
      } catch { /* 请求层提示 */ }
    }
    customerId.value = queryCustomer
    await changeCustomer(queryCustomer)
  }
  if (route.query.source === 'route_call') source.value = 'route_call'
  const queryTrip = Number(route.query.trip_id)
  if (queryTrip) routeTripId.value = queryTrip
})
onBeforeUnmount(() => {
  clearCustomerDebounce()
  clearProductDebounce()
})
</script>

<style scoped>
.record-page { height: 100%; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; padding: 12px 16px 84px; overflow: hidden; }
.record-page > .n-card:first-child { flex: 0 0 auto; }
.product-card { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.product-card :deep(.n-card__content) { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; padding-bottom: 12px; }
.header-grid { display: grid; grid-template-columns: minmax(120px, 1.3fr) minmax(150px, 1.2fr) minmax(85px, 0.85fr) minmax(100px, 0.95fr) minmax(120px, 1.1fr) minmax(150px, 1.2fr); gap: 10px; align-items: end; }
.header-grid > label, .header-grid > .field-item { min-width: 0; }
.header-grid :deep(.n-date-picker) { width: 100%; }
label { display: grid; gap: 5px; color: var(--text-2); font-size: 13px; }
.field-item { display: grid; gap: 5px; color: var(--text-2); font-size: 13px; }
.field-label-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 20px; line-height: 20px; white-space: nowrap; }
.delivered-inline { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; white-space: nowrap; color: var(--text-2); font-size: 12px; }
.card-header-bar { display: flex; align-items: center; gap: 16px; width: 100%; min-width: 0; flex-wrap: wrap; }
.card-title { flex-shrink: 0; font-weight: 600; font-size: 15px; color: var(--text-1); }
.customer-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; font-size: 13px; font-weight: 400; color: var(--text-2); }
.coupon-inline { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; white-space: nowrap; font-weight: 400; }
.coupon-label { font-size: 13px; color: var(--text-2); }
.product-header-bar { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; }
.frequent-inline { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; }
.frequent-label { flex-shrink: 0; font-size: 12px; font-weight: 400; color: var(--text-3); }
.frequent-scroll { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 2px 0; scrollbar-width: thin; }
.frequent-scroll :deep(.n-button) { flex-shrink: 0; }
.hint { color: #888; font-size: 12px; }.warning { color: #d03050; }
.input-hint { font-size: 12px; color: #888; white-space: nowrap; pointer-events: none; }
.input-hint.warning { color: #d03050; }
.table-wrap { flex: 1; min-height: 0; overflow: auto; } table { width: 100%; min-width: 1360px; border-collapse: collapse; }
th, td { padding: 9px 6px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
th { color: var(--text-2); font-weight: 500; background: var(--bg-subtle); }
thead th { position: sticky; top: 0; z-index: 2; background: var(--bg-subtle); box-shadow: inset 0 -1px 0 var(--border); }
.th-with-tip { display: inline-flex; align-items: center; gap: 3px; cursor: help; }
.th-tip-badge { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border: 1px solid currentColor; border-radius: 50%; color: var(--text-3); font-size: 10px; line-height: 1; }
.product-cell { min-width: 220px; }
.sku-cell { min-width: 160px; }
.num-cell { min-width: 130px; }
.money-cell { min-width: 110px; }
.price-cell { min-width: 190px; }
.price-inline { display: flex; align-items: center; gap: 6px; }
.price-inline :deep(.n-input) { flex: 1; min-width: 88px; }
.save-price-check { flex-shrink: 0; white-space: nowrap; font-size: 12px; }
.supplier-cell { min-width: 140px; }
.th-supplier { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.batch-supplier-pop { width: 200px; }
.op-cell { width: 60px; white-space: nowrap; }
.index-col { width: 48px; min-width: 48px; text-align: center; color: var(--text-3); }
td.index-col, td.text-cell, td.op-cell { line-height: 34px; }
.dispatch-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 8px; }
.dispatch-row label.dispatch-field { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.dispatch-row :deep(.n-select), .dispatch-row :deep(.n-input), .dispatch-row :deep(.n-date-picker) { min-width: 0; }
.dispatch-row .line-field :deep(.n-select) { width: 200px; }
.dispatch-row .date-field :deep(.n-date-picker) { width: 135px; }
.dispatch-row .mode-field :deep(.n-select) { width: 125px; }
.dispatch-row .cost-field :deep(.n-input) { width: 110px; }
.action-bar { position: fixed; left: var(--wdm-sider-width, 220px); right: 0; bottom: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 10px 12px; box-sizing: border-box; padding: 10px 16px; background: var(--bg-card); border-top: 1px solid var(--border); box-shadow: 0 -5px 18px rgba(15, 23, 42, 0.08); }
.remark { display: flex; flex: 0 0 170px; align-items: center; gap: 8px; min-width: 160px; white-space: nowrap; }
.remark :deep(.n-input) { flex: 1; }
.pay { display: flex; flex: 0 0 auto; align-items: center; gap: 6px; white-space: nowrap; }
.pay :deep(.n-input) { width: 88px; }
.pay :deep(.n-select) { width: 90px; }
.totals, .footer { display: flex; justify-content: flex-end; gap: 12px; align-items: center; flex-wrap: wrap; font-size: 13px; }
.totals { margin-left: auto; }
.totals strong { color: #d03050; font-size: 16px; }
.confirm-purchase-check { white-space: nowrap; }
@media (max-width: 1280px) { .header-grid { grid-template-columns: repeat(3, minmax(150px, 1fr)); } }
@media (max-width: 768px) { .header-grid { grid-template-columns: repeat(2, minmax(120px, 1fr)); } .coupon-inline { margin-left: 0; } .remark { flex-basis: 100%; } .totals { margin-left: 0; } }
</style>
