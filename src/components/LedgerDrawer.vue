<template>
  <n-drawer :show="show" width="min(1200px, 95vw)" @update:show="emit('update:show', $event)">
    <n-drawer-content
      :title="`${customerName || '客户'} · 往来流水`"
      closable
      :body-content-style="{ display: 'flex', flexDirection: 'column', height: '100%', padding: '14px 20px' }"
    >
      <div class="mode-bar">
        <button
          v-for="opt in MODES"
          :key="opt.value"
          type="button"
          class="pill"
          :class="{ on: mode === opt.value }"
          @click="switchMode(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <template v-if="mode === 'orders'">
        <div class="filter-bar">
          <div class="type-pills">
            <button
              v-for="opt in PAY_FILTERS"
              :key="opt.value"
              type="button"
              class="pill"
              :class="{ on: payStatus === opt.value }"
              @click="selectPayStatus(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
          <div class="filter-actions">
            <n-input
              v-model:value="orderKeyword"
              size="small"
              clearable
              placeholder="搜单号"
              style="width: 200px"
              @keyup.enter="searchOrders"
              @clear="searchOrders"
            />
            <n-button size="small" :loading="ordersLoading" @click="loadOrders(orderPage)">刷新</n-button>
          </div>
        </div>

        <div class="ledger-table-wrap">
          <n-data-table
            class="ledger-table"
            :columns="orderColumns"
            :data="orderRows"
            :loading="ordersLoading"
            :row-key="(r: CustomerOrderLedgerItem) => r.order_id"
            size="small"
            flex-height
            style="height: 100%"
            :bordered="false"
            :single-line="false"
            :scroll-x="1000"
          />
        </div>

        <div class="ledger-foot">
          <span class="foot-hint">共 <b>{{ orderTotal }}</b> 张订单 · 已送达订单按送达时间倒序</span>
          <n-pagination
            v-model:page="orderPage"
            :page-size="orderPageSize"
            :item-count="orderTotal"
            size="small"
            @update:page="loadOrders"
          />
        </div>
      </template>

      <template v-else>
        <div class="ledger-head">
          <div class="type-pills">
            <button
              v-for="opt in TYPE_FILTERS"
              :key="opt.value"
              type="button"
              class="pill"
              :class="{ on: activeType === opt.value }"
              @click="selectType(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
          <n-button size="small" :loading="loading" @click="load(1)">刷新</n-button>
        </div>

        <div class="ledger-table-wrap">
          <n-data-table
            class="ledger-table"
            :columns="columns"
            :data="rows"
            :loading="loading"
            :row-key="(r: LedgerEntry) => r.id"
            size="small"
            flex-height
            style="height: 100%"
            :bordered="false"
            :single-line="false"
          />
        </div>

        <div class="ledger-foot">
          <span class="foot-hint">共 <b>{{ total }}</b> 笔 · 按发生时间倒序，流水只追加不删改</span>
          <n-pagination
            v-model:page="page"
            :page-size="pageSize"
            :item-count="total"
            size="small"
            @update:page="load"
          />
        </div>
      </template>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { h, ref, watch, type VNode } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NSpace, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import { financeApi } from '@/api'
import { formatDate, formatMoney } from '@/utils/format'
import type { CustomerOrderLedgerItem, LedgerEntry } from '@/types'

const props = defineProps<{ show: boolean; customerId: number | null; customerName: string }>()
const emit = defineEmits<{ 'update:show': [boolean] }>()

const router = useRouter()
const message = useMessage()

type Mode = 'orders' | 'raw'
const MODES: { label: string; value: Mode }[] = [
  { label: '按订单汇总', value: 'orders' },
  { label: '原始往来明细', value: 'raw' },
]
const mode = ref<Mode>('orders')

// ---------- 按订单汇总（一张单一行） ----------
type PayFilter = '' | 'unpaid' | 'paid'
const PAY_FILTERS: { label: string; value: PayFilter }[] = [
  { label: '全部', value: '' },
  { label: '未结清', value: 'unpaid' },
  { label: '已结清', value: 'paid' },
]
const orderRows = ref<CustomerOrderLedgerItem[]>([])
const orderTotal = ref(0)
const orderPage = ref(1)
const orderPageSize = 50
const ordersLoading = ref(false)
const payStatus = ref<PayFilter>('')
const orderKeyword = ref('')

const ORDER_STATUS_META: Record<string, { label: string; type: 'default' | 'success' | 'warning' | 'error' }> = {
  paid: { label: '已结清', type: 'success' },
  partial: { label: '部分', type: 'warning' },
  unpaid: { label: '未付', type: 'error' },
}

const SETTLE_METHOD_LABEL: Record<string, string> = {
  wechat: '微信',
  alipay: '支付宝',
  cash: '现金',
  other: '其他',
  wx_miniprogram: '小程序微信',
  prepay: '预收抵扣',
  return_settle: '退货平单',
}

const muted = (text: string) => h('span', { class: 'muted' }, text)

function openOrder(orderId: number) {
  emit('update:show', false)
  router.push(`/order-center/detail/${orderId}`)
}

function otherDeductions(r: CustomerOrderLedgerItem): { label: string; amount: string }[] {
  const items: { label: string; amount: string }[] = []
  if (Number(r.prepay_offset_amount) > 0) items.push({ label: '预收', amount: r.prepay_offset_amount })
  const returned = Number(r.returned_amount) + Number(r.return_freight_offset_amount)
  if (returned > 0) items.push({ label: '退货', amount: returned.toFixed(2) })
  if (Number(r.vendor_offset_amount) > 0) items.push({ label: '供应商互抵', amount: Number(r.vendor_offset_amount).toFixed(2) })
  if (Number(r.return_settled_amount) > 0) items.push({ label: '退货平单', amount: r.return_settled_amount })
  if (r.freight_mode === 'deduct' && Number(r.freight_cost) > 0 && r.freight_cost) {
    items.push({ label: '运费', amount: r.freight_cost })
  }
  return items
}

const orderColumns: DataTableColumns<CustomerOrderLedgerItem> = [
  {
    title: '单号',
    key: 'order_no',
    width: 156,
    render: (r) => {
      const meta = ORDER_STATUS_META[r.pay_status]
      const tag: VNode = h(
        NTag,
        { size: 'tiny', bordered: false, round: true, type: meta?.type ?? 'default', style: 'margin-top: 2px' },
        { default: () => meta?.label ?? r.pay_status },
      )
      return h('div', { class: 'order-no-cell' }, [
        h(NButton, { text: true, type: 'primary', size: 'small', onClick: () => openOrder(r.order_id) }, { default: () => r.order_no }),
        tag,
      ])
    },
  },
  {
    title: '送达日期',
    key: 'delivered_at',
    width: 88,
    render: (r) => h('span', { class: 'num muted-2' }, formatDate(r.delivered_at, 'YYYY-MM-DD')),
  },
  {
    title: '实送',
    key: 'delivered_amount',
    align: 'right',
    width: 82,
    render: (r) => h('span', { class: 'num' }, formatMoney(r.delivered_amount)),
  },
  {
    title: '结算日期',
    key: 'settled_at',
    width: 88,
    render: (r) =>
      r.settled_at
        ? h('span', { class: 'num muted-2' }, formatDate(r.settled_at, 'YYYY-MM-DD'))
        : muted('—'),
  },
  {
    title: '结算方式',
    key: 'settle_methods',
    width: 82,
    render: (r) => {
      if (!r.settle_methods?.length) return muted('—')
      return h(
        NSpace,
        { size: 4, wrap: true },
        {
          default: () =>
            r.settle_methods.map((m) =>
              h(NTag, { size: 'tiny', bordered: false, round: true }, { default: () => SETTLE_METHOD_LABEL[m] ?? m }),
            ),
        },
      )
    },
  },
  {
    title: '已收 / 未付',
    key: 'paid_amount',
    align: 'right',
    width: 96,
    render: (r) => {
      const nodes: VNode[] = [h('div', { class: 'num' }, formatMoney(r.paid_amount))]
      if (Number(r.unpaid_amount) > 0) {
        nodes.push(h('div', { class: 'num unpaid-sub' }, `未付 ${formatMoney(r.unpaid_amount)}`))
      }
      return h('div', nodes)
    },
  },
  {
    title: '抹零',
    key: 'discount_amount',
    align: 'right',
    width: 66,
    render: (r) =>
      Number(r.discount_amount) > 0 ? h('span', { class: 'num' }, formatMoney(r.discount_amount)) : muted('—'),
  },
  {
    title: '优惠券',
    key: 'coupon_amount',
    align: 'right',
    width: 78,
    render: (r) => {
      if (!(Number(r.coupon_amount) > 0)) return muted('—')
      const amount = h('div', { class: 'num' }, `-${formatMoney(r.coupon_amount)}`)
      if (!r.coupon_name) return amount
      return h('div', [
        amount,
        h('div', { class: 'sub muted', title: r.coupon_name }, r.coupon_name),
      ])
    },
  },
  {
    title: '运费',
    key: 'freight_mode',
    align: 'right',
    width: 78,
    render: (r) => {
      if (r.freight_mode === 'deduct') {
        return h('div', [
          h('div', { class: 'num' }, formatMoney(r.freight_cost ?? 0)),
          h('div', { class: 'sub muted' }, '包邮·抵扣'),
        ])
      }
      if (r.freight_mode === 'store_paid') {
        return h('div', [
          h('div', { class: 'num' }, formatMoney(r.freight_cost ?? 0)),
          h('div', { class: 'sub muted' }, '本店付'),
        ])
      }
      if (r.freight_mode === 'customer_paid') return h('span', {}, '客户自付')
      return muted('—')
    },
  },
  {
    title: '抵扣',
    key: 'other_deductions',
    width: 92,
    render: (r) => {
      const items = otherDeductions(r)
      if (!items.length) return muted('无')
      return h(
        NSpace,
        { size: 4, wrap: true },
        {
          default: () =>
            items.map((item) => {
              const text = `${item.label} -${formatMoney(item.amount)}`
              return h(
                NTag,
                { size: 'tiny', bordered: false, round: true, type: 'warning', title: text },
                { default: () => text },
              )
            }),
        },
      )
    },
  },
  {
    title: '利润',
    key: 'profit',
    align: 'right',
    width: 94,
    render: (r) => {
      const n = Number(r.profit)
      const cls = n < 0 ? 'profit-neg' : n > 0 ? 'profit-pos' : ''
      return h('span', { class: ['num', cls] }, formatMoney(r.profit))
    },
  },
]

function selectPayStatus(val: PayFilter) {
  if (payStatus.value === val) return
  payStatus.value = val
  loadOrders(1)
}

function searchOrders() {
  loadOrders(1)
}

async function loadOrders(to = orderPage.value) {
  if (!props.customerId) return
  ordersLoading.value = true
  try {
    const res = await financeApi.orderLedger(props.customerId, {
      pay_status: payStatus.value || undefined,
      keyword: orderKeyword.value.trim() || undefined,
      page: to,
      page_size: orderPageSize,
    })
    orderRows.value = res.items
    orderTotal.value = res.total
    orderPage.value = res.page
  } catch {
    message.error('订单汇总加载失败')
  } finally {
    ordersLoading.value = false
  }
}

// ---------- 原始往来明细 ----------
const rows = ref<LedgerEntry[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 50
const loading = ref(false)
const activeType = ref('')
const rawLoaded = ref(false)

const TYPE_FILTERS = [
  { label: '全部', value: '' },
  { label: '送货', value: 'delivery' },
  { label: '收款', value: 'payment' },
  { label: '抹零减免', value: 'discount' },
  { label: '退货', value: 'return' },
  { label: '运费抵扣', value: 'freight_offset' },
  { label: '对冲', value: 'offset' },
]

const TYPE_LABEL: Record<string, string> = {
  delivery: '送货',
  freight_offset: '运费抵扣',
  payment: '收款',
  return: '退货',
  discount: '抹零减免',
  offset: '对冲',
}
const TYPE_TAG: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  delivery: 'info',
  freight_offset: 'warning',
  payment: 'success',
  return: 'error',
  discount: 'warning',
  offset: 'default',
}

function refLabel(r: LedgerEntry) {
  if (r.order_id) return `订单 #${r.order_id}`
  if (r.ref_type === 'payment' && r.ref_id) return `收款 #${r.ref_id}`
  if (r.ref_type === 'return_order' && r.ref_id) return `退货 #${r.ref_id}`
  if (r.ref_id) return `#${r.ref_id}`
  return '—'
}

const columns: DataTableColumns<LedgerEntry> = [
  {
    title: '发生时间',
    key: 'occurred_at',
    width: 94,
    render: (r) => h('span', { class: 'num muted-2' }, formatDate(r.occurred_at, 'YYYY-MM-DD')),
  },
  {
    title: '类型',
    key: 'type',
    width: 92,
    render: (r) =>
      h(NTag, { size: 'small', bordered: false, round: true, type: TYPE_TAG[r.type] ?? 'default' }, {
        default: () => TYPE_LABEL[r.type] ?? r.type,
      }),
  },
  {
    title: '单据',
    key: 'ref',
    width: 104,
    render: (r) => h('span', { class: 'num' }, refLabel(r)),
  },
  {
    title: '增加',
    key: 'plus',
    align: 'right',
    width: 100,
    render: (r) =>
      Number(r.amount) > 0
        ? h('span', { class: 'amt-plus num' }, formatMoney(r.amount))
        : h('span', { class: 'muted' }, '—'),
  },
  {
    title: '减少',
    key: 'minus',
    align: 'right',
    width: 100,
    render: (r) =>
      Number(r.amount) < 0
        ? h('span', { class: 'amt-minus num' }, formatMoney(Math.abs(Number(r.amount))))
        : h('span', { class: 'muted' }, '—'),
  },
  {
    title: '余额',
    key: 'balance_after',
    align: 'right',
    width: 106,
    render: (r) =>
      h(
        'b',
        { class: 'num', style: Number(r.balance_after) < 0 ? 'color: var(--success)' : '' },
        formatMoney(r.balance_after),
      ),
  },
  {
    title: '操作人',
    key: 'operator_name',
    width: 84,
    render: (r) => r.operator_name || h('span', { class: 'muted' }, '—'),
  },
  {
    title: '备注',
    key: 'remark',
    minWidth: 150,
    ellipsis: { tooltip: true },
    render: (r) => r.remark || h('span', { class: 'muted' }, '—'),
  },
]

function selectType(val: string) {
  if (activeType.value === val) return
  activeType.value = val
  load(1)
}

async function load(to = page.value) {
  if (!props.customerId) return
  loading.value = true
  try {
    const res = await financeApi.ledger(props.customerId, {
      page: to,
      page_size: pageSize,
      type: activeType.value || undefined,
    })
    rows.value = res.items
    total.value = res.total
    page.value = res.page
    rawLoaded.value = true
  } catch {
    message.error('流水加载失败')
  } finally {
    loading.value = false
  }
}

function switchMode(next: Mode) {
  if (mode.value === next) return
  mode.value = next
  if (next === 'raw' && !rawLoaded.value) load(1)
}

watch(
  () => [props.show, props.customerId],
  ([show, id]) => {
    if (!show || !id) return
    mode.value = 'orders'
    payStatus.value = ''
    orderKeyword.value = ''
    orderPage.value = 1
    orderRows.value = []
    orderTotal.value = 0
    activeType.value = ''
    rows.value = []
    total.value = 0
    rawLoaded.value = false
    loadOrders(1)
  },
)
</script>

<style scoped>
.mode-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}
.filter-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.filter-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ledger-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.type-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.pill {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-card);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.pill:hover {
  border-color: var(--primary-border);
  color: var(--primary);
}
.pill.on {
  background: var(--primary-soft);
  border-color: var(--primary);
  color: var(--primary);
  font-weight: 600;
}

.order-no-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.order-no-cell :deep(.n-button) {
  font-size: 12px;
  white-space: nowrap;
}

.ledger-table-wrap {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.ledger-table :deep(.n-data-table-th),
.ledger-table :deep(.n-data-table-td) {
  padding: 6px 8px;
  font-size: 12px;
}
.ledger-table :deep(.n-data-table-th:last-child),
.ledger-table :deep(.n-data-table-td:last-child) {
  padding-right: 18px;
}
.ledger-table :deep(.n-data-table-tr:last-child .n-data-table-td) {
  padding-bottom: 12px;
}
.ledger-table :deep(.n-data-table-th) {
  background: var(--bg-subtle);
  color: var(--text-2);
  font-weight: 600;
}
.ledger-table :deep(.n-data-table-td .n-tag) {
  font-size: 11px;
  max-width: 100%;
}
.ledger-table :deep(.n-data-table-td .n-tag__content) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.ledger-foot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-3);
}
.foot-hint b { color: var(--text-1); }

:deep(.num) { font-variant-numeric: tabular-nums; }
:deep(.muted) { color: var(--text-3); }
:deep(.muted-2) { color: var(--text-2); font-size: 12px; }
:deep(.sub) { font-size: 11.5px; line-height: 1.3; }
:deep(.unpaid-sub) { color: var(--danger); font-size: 11.5px; line-height: 1.3; }
:deep(.profit-pos) { color: var(--success); font-weight: 600; }
:deep(.profit-neg) { color: var(--danger); font-weight: 700; }
:deep(.amt-plus) { color: var(--danger); font-weight: 600; }
:deep(.amt-minus) { color: var(--success); font-weight: 600; }
</style>
