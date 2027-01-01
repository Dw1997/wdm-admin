<template>
  <div class="page-container purchase-receipts-page">
    <!-- 第一段：顶部固定筛选区 -->
    <div class="card-section filter-card">
      <div class="page-header">
        <h2 class="page-title">采购入库与进货记录</h2>
        <n-space>
          <n-button type="primary" @click="openCreate">采购入库</n-button>
          <n-button type="warning" @click="openReturn">手动退回供应商</n-button>
        </n-space>
      </div>

      <n-tabs v-model:value="activeTab" type="line" size="small" class="page-tabs">
        <n-tab name="pickups" tab="供应商对单拿货" />
        <n-tab name="receipts" tab="全部进货记录" />
      </n-tabs>

      <!-- 供应商对单拿货筛选 -->
      <div v-if="activeTab === 'pickups'" class="filter-bar">
        <n-radio-group :value="pickupStatus" size="small" @update:value="onPickupStatusChange">
          <n-radio-button value="unconfirmed">未确认</n-radio-button>
          <n-radio-button value="confirmed">已确认</n-radio-button>
          <n-radio-button value="all">全部</n-radio-button>
        </n-radio-group>
        <n-select
          v-model:value="pickupVendorId"
          :options="realVendorOptions"
          filterable :filter="pinyinSelectFilter"
          clearable
          placeholder="筛选供应商"
          style="width: 190px"
          @update:value="loadPickups"
        />
        <n-button-group size="small">
          <n-button :type="pickupDatePreset === 'all' ? 'primary' : 'default'" @click="applyDatePreset('all')">全部</n-button>
          <n-button :type="pickupDatePreset === 'today' ? 'primary' : 'default'" @click="applyDatePreset('today')">今天</n-button>
          <n-button :type="pickupDatePreset === 'yesterday' ? 'primary' : 'default'" @click="applyDatePreset('yesterday')">昨天</n-button>
          <n-button :type="pickupDatePreset === 'last7' ? 'primary' : 'default'" @click="applyDatePreset('last7')">近7天</n-button>
        </n-button-group>
        <n-date-picker v-model:value="pickupDateRange" type="daterange" clearable @update:value="onPickupDateChange" />
        <n-button @click="loadPickups">刷新</n-button>
      </div>

      <!-- 全部进货记录筛选 -->
      <div v-else class="filter-bar">
        <n-select v-model:value="sourceFilter" :options="sourceOptions" clearable placeholder="全部类型" style="width: 150px" @update:value="resetPage" />
        <n-select v-model:value="statusFilter" :options="statusOptions" clearable placeholder="全部状态" style="width: 130px" @update:value="resetPage" />
        <n-select v-model:value="vendorFilter" :options="vendorFilterOptions" filterable :filter="pinyinSelectFilter" clearable placeholder="筛选供应商" style="width: 190px" @update:value="resetPage" />
        <n-select v-model:value="spuFilter" :options="spuOptions" filterable :filter="pinyinSelectFilter" clearable placeholder="筛选商品 (SPU)" style="width: 220px" @update:value="resetPage" />
        <n-date-picker v-model:value="dateRange" type="daterange" clearable @update:value="resetPage" />
        <n-button @click="load">刷新</n-button>
      </div>
    </div>

    <!-- 第二段：中间自适应滚动列表区 -->
    <div class="card-section table-card">
      <n-spin v-if="activeTab === 'pickups'" :show="pickupLoading" class="pickup-spin">
        <div class="pickup-scroll">
          <div v-if="pickupData.groups.length" class="pickup-group-list">
            <n-card v-for="group in pickupData.groups" :key="pickupGroupKey(group)" size="small">
              <template #header>
                <n-space align="center" :size="10">
                  <span class="pickup-date">{{ group.date }}</span>
                  <strong>{{ group.vendor_name }}</strong>
                  <n-tag size="small" :type="group.unconfirmed_count > 0 ? 'warning' : 'success'">
                    {{ group.unconfirmed_count > 0 ? `待确认 ${group.unconfirmed_count} 笔` : `全部已确认 ${group.confirmed_count} 笔` }}
                  </n-tag>
                  <span class="pickup-total">
                    {{ group.unconfirmed_count > 0 ? '待确认合计' : '合计' }}：
                    <strong class="money">¥{{ groupTotal(group).toFixed(2) }}</strong>
                  </span>
                </n-space>
              </template>
              <template #header-extra>
                <n-button
                  v-if="group.unconfirmed_count > 0"
                  type="primary"
                  size="small"
                  :loading="!!confirmingGroups[pickupGroupKey(group)]"
                  @click="requestConfirmGroup(group)"
                >
                  一键确认拿货
                </n-button>
              </template>
              <n-data-table size="small" :columns="pickupColumns(group)" :data="group.items" :bordered="false" :scroll-x="1080" />
            </n-card>
          </div>
          <n-empty v-else description="暂无对单拿货记录" style="padding: 40px 0" />
        </div>
      </n-spin>

      <n-data-table
        v-else
        class="receipts-table"
        flex-height
        remote
        size="small"
        :columns="columns"
        :data="receipts"
        :loading="loading"
        :bordered="false"
        :scroll-x="1280"
        :row-key="(r: PurchaseReceipt) => r.id"
      />
    </div>

    <!-- 第三段：底部固定栏 -->
    <div class="pagination-footer">
      <n-space v-if="activeTab === 'pickups'" align="center" :size="24" class="pickup-summary">
        <span>共 <strong>{{ pickupData.total_groups }}</strong> 个分组</span>
        <span>未确认 <strong>{{ pickupData.unconfirmed_items }}</strong> / 总 <strong>{{ pickupData.total_items }}</strong> 行</span>
        <span>待确认金额 <strong class="money">¥{{ pickupPendingAmount.toFixed(2) }}</strong></span>
      </n-space>
      <template v-else>
        <span class="result-count">共 {{ total }} 条</span>
        <n-pagination
          :page="page"
          :page-size="pageSize"
          :item-count="total"
          :page-sizes="[20, 50, 100]"
          show-size-picker
          @update:page="onPageChange"
          @update:page-size="onPageSizeChange"
        />
      </template>
    </div>

    <!-- 采购入库弹窗（产地采购 / 本地市场进货，支持按 SPU 或 SKU，支持勾选当场付款） -->
    <n-modal v-model:show="createVisible" preset="card" title="采购入库（产地 / 本地市场进货）" style="width: 820px; max-width: 96vw">
      <n-form label-placement="left" label-width="92">
        <n-form-item label="供应商">
          <n-select v-model:value="createVendorId" :options="vendorFilterOptions" filterable :filter="pinyinSelectFilter" style="width: 320px" />
          <span style="margin-left: 12px; color: #888; font-size: 12px">选具体供应商将记应付；选“自己进货”不记应付</span>
        </n-form-item>
        <n-form-item label="备注">
          <n-input v-model:value="createRemark" placeholder="如：产地直采、市场补货（可选）" />
        </n-form-item>
      </n-form>

      <div v-for="(row, index) in formItems" :key="index" class="purchase-row">
        <n-select
          v-model:value="row.mode"
          :options="[{ label: '按SPU', value: 'spu' }, { label: '按SKU', value: 'sku' }]"
          style="width: 92px"
          @update:value="() => { row.spu_id = null; row.sku_id = null; row.update_cost = false }"
        />
        <n-select
          v-if="row.mode === 'spu'"
          v-model:value="row.spu_id"
          :options="spuOptions"
          filterable :filter="pinyinSelectFilter"
          placeholder="选择商品 (SPU，按基础单位)"
        />
        <n-select
          v-else
          v-model:value="row.sku_id"
          :options="skuOptions"
          filterable :filter="pinyinSelectFilter"
          placeholder="选择具体规格 (SKU)"
        />
        <n-input v-model:value="row.quantity" placeholder="数量" :allow-input="allowQtyInput(true)" />
        <n-input v-model:value="row.unit_cost" placeholder="实际进价" />
        <n-checkbox v-model:checked="row.update_cost" :disabled="row.mode === 'spu'">更新成本</n-checkbox>
        <n-button text type="error" :disabled="formItems.length === 1" @click="formItems.splice(index, 1)">删除</n-button>
      </div>

      <div v-if="createVendorId > 0" style="margin: 12px 0; padding: 12px; background: var(--n-color-embedded); border-radius: 6px">
        <n-space align="center" wrap>
          <n-checkbox v-model:checked="paidNow">当场已付款</n-checkbox>
          <template v-if="paidNow">
            <n-select v-model:value="payMethod" :options="payMethods" style="width: 120px" />
            <n-input v-model:value="payAmount" placeholder="实付金额（留空默认全额）" style="width: 200px" />
          </template>
        </n-space>
      </div>

      <n-space justify="space-between" align="center" style="margin-top: 12px">
        <div>本单合计：<strong>¥{{ createTotal.toFixed(2) }}</strong></div>
        <n-space>
          <n-button @click="formItems.push(blank())">添加商品</n-button>
          <n-button :loading="saving" @click="saveDraft">保存草稿</n-button>
          <n-button type="primary" :loading="saving" @click="save">确认入库</n-button>
        </n-space>
      </n-space>
    </n-modal>

    <!-- 手动退回供应商弹窗 -->
    <n-modal v-model:show="returnVisible" preset="card" title="手动退回供应商（不联动客户退货）" style="width: 780px; max-width: 96vw">
      <n-form label-placement="left" label-width="100">
        <n-form-item label="目标供应商" required>
          <n-select v-model:value="returnVendorId" :options="realVendorOptions" filterable :filter="pinyinSelectFilter" placeholder="选择退回的供应商" style="width: 320px" />
        </n-form-item>
        <n-form-item label="退货原因">
          <n-input v-model:value="returnRemark" placeholder="如：次日收检车内退货后退回市场卖家" />
        </n-form-item>
      </n-form>

      <div v-for="(row, index) in returnItems" :key="index" class="return-row">
        <n-select
          v-model:value="row.mode"
          :options="[{ label: '按SPU', value: 'spu' }, { label: '按SKU', value: 'sku' }]"
          style="width: 92px"
          @update:value="() => { row.spu_id = null; row.sku_id = null }"
        />
        <n-select
          v-if="row.mode === 'spu'"
          v-model:value="row.spu_id"
          :options="spuOptions"
          filterable :filter="pinyinSelectFilter"
          placeholder="选择商品 (SPU)"
        />
        <n-select
          v-else
          v-model:value="row.sku_id"
          :options="skuOptions"
          filterable :filter="pinyinSelectFilter"
          placeholder="选择规格 (SKU)"
        />
        <n-input v-model:value="row.quantity" placeholder="退货数量" :allow-input="allowQtyInput(true)" />
        <n-input v-model:value="row.unit_cost" placeholder="退货单价" />
        <n-select v-model:value="row.stockAction" placeholder="库存处理"
          :options="[{ label: '扣自有库存', value: 'deduct' }, { label: '不扣库存', value: 'skip' }]" />
        <n-button text type="error" :disabled="returnItems.length === 1" @click="returnItems.splice(index, 1)">删除</n-button>
      </div>

      <n-space justify="end" style="margin-top: 12px">
        <n-button @click="returnItems.push(blank())">添加商品</n-button>
        <n-button type="warning" :loading="saving" @click="saveReturn">确认退回供应商</n-button>
      </n-space>
    </n-modal>

    <!-- 更正进价 / 供应商弹窗 -->
    <n-modal v-model:show="correctVisible" preset="card" title="更正实际进价 / 供应商" style="width: 480px; max-width: 95vw">
      <n-space vertical v-if="correctItemLabel">
        <div>商品：{{ correctItemLabel }}，原进价 ¥{{ correctOriginalCost }}</div>
        <n-select
          v-model:value="correctVendorId"
          :options="correctSourceType === 'order' ? realVendorOptions : vendorFilterOptions"
          filterable :filter="pinyinSelectFilter"
          placeholder="供应商"
        />
        <n-input v-model:value="correctCost" placeholder="更正后的实际进价" />
        <n-input v-model:value="correctReason" placeholder="更正原因（必填，将自动冲正重记应付并重算利润）" />
        <n-space justify="end">
          <n-button @click="correctVisible = false">取消</n-button>
          <n-button type="primary" :loading="saving" @click="saveCorrection">保存更正</n-button>
        </n-space>
      </n-space>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { pinyinSelectFilter } from '@/utils/pinyin'
import { computed, h, onMounted, ref, watch } from 'vue'
import { NButton, NInput, NTag, type DataTableColumns } from 'naive-ui'
import dayjs from 'dayjs'
import { fetchAllPages, productApi, purchaseApi, vendorApi } from '@/api'
import { allowQtyInput } from '@/utils/quantity'
import { confirmAction } from '@/utils/confirm'
import type {
  ProductSKU,
  ProductSPU,
  PurchaseReceipt,
  Vendor,
  VendorPickupGroup,
  VendorPickupItem,
  VendorPickupList,
  VendorPickupStatus,
} from '@/types'

type Row = { stockAction?: 'deduct' | 'skip'; mode: 'spu' | 'sku'; spu_id: number | null; sku_id: number | null; quantity: string; unit_cost: string; update_cost: boolean }
const blank = (): Row => ({ mode: 'spu', spu_id: null, sku_id: null, quantity: '1', unit_cost: '', update_cost: false })

const COST_PATTERN = /^\d+(?:\.\d{1,4})?$/

const message = useMessage()
const dialog = useDialog()

const activeTab = ref<string>('pickups')

const receipts = ref<PurchaseReceipt[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const saving = ref(false)
const receiptsDirty = ref(false)

const createVisible = ref(false)
const createVendorId = ref<number>(0)
const createRemark = ref('')
const paidNow = ref(false)
const payMethod = ref<'cash' | 'wechat' | 'alipay' | 'other'>('wechat')
const payAmount = ref('')
const formItems = ref<Row[]>([blank()])

const returnVisible = ref(false)
const returnVendorId = ref<number | null>(null)
const returnRemark = ref('')
const returnItems = ref<Row[]>([blank()])

const correctVisible = ref(false)
const correctReceiptId = ref<number | null>(null)
const correctVersion = ref(0)
const correctSourceType = ref<'order' | 'stock' | 'return'>('stock')
const correctItemId = ref<number | null>(null)
const correctItemLabel = ref('')
const correctOriginalCost = ref('')
const correctVendorId = ref<number>(0)
const correctCost = ref('')
const correctReason = ref('')

const sourceFilter = ref<string | null>(null)
const statusFilter = ref<string | null>(null)
const vendorFilter = ref<number | null>(null)
const spuFilter = ref<number | null>(null)
const dateRange = ref<[number, number] | null>(null)

// 对单拿货筛选
const pickupStatus = ref<VendorPickupStatus>('unconfirmed')
const pickupVendorId = ref<number | null>(null)
const pickupDateRange = ref<[number, number] | null>(null)
const pickupDatePreset = ref<'all' | 'today' | 'yesterday' | 'last7' | 'custom'>('all')
const pickupLoading = ref(false)
const pickupData = ref<VendorPickupList>({
  total_groups: 0,
  total_items: 0,
  unconfirmed_items: 0,
  confirmed_items: 0,
  total_amount: '0',
  unconfirmed_amount: '0',
  groups: [],
})
// 未确认行微调后的进价，key 为 order_item_id
const pickupCostEdits = ref<Record<number, string>>({})
const confirmingGroups = ref<Record<string, boolean>>({})
const confirmingRows = ref<Record<number, boolean>>({})

const sourceOptions = [
  { label: '采购入库', value: 'stock' },
  { label: '临时拿货', value: 'order' },
  { label: '退回供应商', value: 'return' },
]
const statusOptions = [
  { label: '草稿', value: 'draft' },
  { label: '已确认', value: 'confirmed' },
  { label: '已取消', value: 'cancelled' },
]
const payMethods = [
  { label: '微信', value: 'wechat' },
  { label: '现金', value: 'cash' },
  { label: '支付宝', value: 'alipay' },
  { label: '其他', value: 'other' },
]

const spuOptions = ref<{ label: string; value: number }[]>([])
const skuOptions = ref<{ label: string; value: number }[]>([])
const realVendorOptions = ref<{ label: string; value: number }[]>([])
const vendorFilterOptions = computed(() => [
  { label: '自己进货（不记应付）', value: 0 },
  ...realVendorOptions.value,
])

const createTotal = computed(() =>
  formItems.value.reduce((sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.unit_cost) || 0), 0),
)

const sourceMeta: Record<string, { label: string; type: 'info' | 'success' | 'warning' }> = {
  stock: { label: '采购入库', type: 'success' },
  order: { label: '临时拿货', type: 'info' },
  return: { label: '退回供应商', type: 'warning' },
}

const columns: DataTableColumns<PurchaseReceipt> = [
  {
    title: '时间',
    key: 'purchased_at',
    width: 160,
    render: (row) => (row.purchased_at ? new Date(row.purchased_at).toLocaleString('zh-CN') : '待确认'),
  },
  {
    title: '类型',
    key: 'source_type',
    width: 105,
    render: (row) => {
      const m = sourceMeta[row.source_type] || { label: row.source_type, type: 'info' as const }
      return h(NTag, { size: 'small', type: m.type }, { default: () => m.label })
    },
  },
  { title: '关联订单', key: 'order_no', width: 150, render: (row) => row.order_no || '—' },
  { title: '供应商', key: 'vendor_name', width: 140 },
  {
    title: '商品 / 数量 / 单价',
    key: 'items',
    minWidth: 240,
    render: (row) =>
      row.items
        .map((i) => `${i.sku_name || `${i.spu_name}(${i.base_unit})`} × ${i.quantity} @ ¥${i.unit_cost}`)
        .join('；'),
  },
  {
    title: '金额',
    key: 'total_amount',
    width: 110,
    render: (row) => (row.source_type === 'return' ? `-¥${row.total_amount}` : `¥${row.total_amount}`),
  },
  {
    title: '供应商互抵',
    key: 'vendor_offset_amount',
    width: 108,
    render: (row) => Number(row.vendor_offset_amount) > 0 ? `¥${row.vendor_offset_amount}` : '—',
  },
  {
    title: '已付金额',
    key: 'paid_amount',
    width: 100,
    render: (row) => (Number(row.paid_amount) > 0 ? `¥${row.paid_amount}` : '—'),
  },
  {
    title: '状态',
    key: 'status',
    width: 85,
    render: (row) => ({ draft: '草稿', confirmed: '已确认', cancelled: '已取消' })[row.status],
  },
  {
    title: '操作',
    key: 'action',
    width: 160,
    render: (row) => {
      if (row.status === 'draft') {
        return h(NButton, { text: true, type: 'primary', onClick: () => confirmDraft(row) }, { default: () => row.source_type === 'order' ? '确认拿货' : '确认入库' })
      }
      if (row.status === 'confirmed' && row.source_type !== 'return') {
        return h(
          'div',
          { style: 'display:flex;flex-wrap:wrap;gap:4px' },
          row.items.map((item) =>
            h(
              NButton,
              { text: true, type: 'primary', onClick: () => openCorrection(row, item) },
              { default: () => '更正进价/供应商' },
            ),
          ),
        )
      }
      return '—'
    },
  },
]

// ---------- 对单拿货 ----------
function pickupGroupKey(group: VendorPickupGroup) {
  return `${group.date}#${group.vendor_id}`
}

function pickupCostOf(item: VendorPickupItem) {
  const edited = pickupCostEdits.value[item.order_item_id]
  return edited !== undefined ? edited : item.unit_cost
}

function isCostEdited(item: VendorPickupItem) {
  const edited = pickupCostEdits.value[item.order_item_id]
  return edited !== undefined && edited !== item.unit_cost
}

function lineAmount(item: VendorPickupItem) {
  return (Number(item.quantity) || 0) * (Number(pickupCostOf(item)) || 0)
}

function groupTotal(group: VendorPickupGroup) {
  const items = group.unconfirmed_count > 0 ? group.items.filter((i) => !i.confirmed) : group.items
  return items.reduce((sum, item) => sum + lineAmount(item), 0)
}

const pickupPendingAmount = computed(() =>
  pickupData.value.groups.reduce(
    (sum, group) => sum + group.items.filter((i) => !i.confirmed).reduce((s, item) => s + lineAmount(item), 0),
    0,
  ),
)

function pickupColumns(group: VendorPickupGroup): DataTableColumns<VendorPickupItem> {
  return [
    {
      title: '关联订单',
      key: 'order_no',
      width: 150,
      render: (row) => h('span', { class: 'pickup-order-no' }, row.order_no),
    },
    { title: '客户', key: 'customer_name', width: 120 },
    {
      title: '商品 / 规格',
      key: 'spu_name',
      minWidth: 180,
      render: (row) => row.sku_name || row.spu_name,
    },
    {
      title: '数量',
      key: 'quantity',
      width: 100,
      render: (row) => row.quantity,
    },
    {
      title: '实际进价',
      key: 'unit_cost',
      width: 140,
      render: (row) => {
        if (row.confirmed) return `¥${Number(row.unit_cost).toFixed(2)}`
        return h(NInput, {
          size: 'small',
          value: pickupCostOf(row),
          status: isCostEdited(row) ? 'warning' : undefined,
          onUpdateValue: (value: string) => {
            pickupCostEdits.value[row.order_item_id] = value
          },
        })
      },
    },
    {
      title: '小计',
      key: 'amount',
      width: 110,
      render: (row) => `¥${lineAmount(row).toFixed(2)}`,
    },
    {
      title: '状态',
      key: 'confirmed',
      width: 90,
      render: (row) =>
        h(
          NTag,
          { size: 'small', type: row.confirmed ? 'success' : 'warning' },
          { default: () => (row.confirmed ? '已确认' : '未确认') },
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 140,
      render: (row) => {
        if (!row.confirmed) {
          return h(
            NButton,
            {
              text: true,
              type: 'primary',
              size: 'small',
              loading: !!confirmingRows.value[row.order_item_id],
              onClick: () => requestConfirm([row], group, pickupGroupKey(group), row.order_item_id),
            },
            { default: () => '单行确认' },
          )
        }
        if (
          row.purchase_receipt_id != null &&
          row.purchase_receipt_version != null &&
          row.purchase_receipt_item_id != null
        ) {
          return h(
            NButton,
            { text: true, type: 'primary', size: 'small', onClick: () => openPickupCorrection(group, row) },
            { default: () => '更正进价/供应商' },
          )
        }
        return '—'
      },
    },
  ]
}

async function loadPickups() {
  pickupLoading.value = true
  try {
    pickupData.value = await purchaseApi.vendorPickups({
      status: pickupStatus.value,
      vendor_id: pickupVendorId.value ?? undefined,
      date_from: pickupDateRange.value ? dayjs(pickupDateRange.value[0]).format('YYYY-MM-DD') : undefined,
      date_to: pickupDateRange.value ? dayjs(pickupDateRange.value[1]).format('YYYY-MM-DD') : undefined,
    })
  } finally {
    pickupLoading.value = false
  }
}

function onPickupStatusChange(value: string | number | boolean) {
  pickupStatus.value = value as VendorPickupStatus
  void loadPickups()
}

function applyDatePreset(preset: 'all' | 'today' | 'yesterday' | 'last7') {
  pickupDatePreset.value = preset
  const today = dayjs()
  if (preset === 'all') {
    pickupDateRange.value = null
  } else if (preset === 'today') {
    pickupDateRange.value = [today.startOf('day').valueOf(), today.endOf('day').valueOf()]
  } else if (preset === 'yesterday') {
    const yesterday = today.subtract(1, 'day')
    pickupDateRange.value = [yesterday.startOf('day').valueOf(), yesterday.endOf('day').valueOf()]
  } else {
    pickupDateRange.value = [today.subtract(6, 'day').startOf('day').valueOf(), today.endOf('day').valueOf()]
  }
  void loadPickups()
}

function onPickupDateChange() {
  pickupDatePreset.value = pickupDateRange.value ? 'custom' : 'all'
  void loadPickups()
}

function requestConfirmGroup(group: VendorPickupGroup) {
  requestConfirm(
    group.items.filter((i) => !i.confirmed),
    group,
    pickupGroupKey(group),
  )
}

function requestConfirm(targets: VendorPickupItem[], group: VendorPickupGroup, key: string, rowId?: number) {
  if (!targets.length) return
  for (const item of targets) {
    if (!COST_PATTERN.test(pickupCostOf(item))) {
      message.warning(
        `「${item.sku_name || item.spu_name}」实际进价无效，请填写非负数字（最多 4 位小数）`,
      )
      return
    }
  }
  const totalAmount = targets.reduce((sum, item) => sum + lineAmount(item), 0)
  const rowLoading = rowId !== undefined
  confirmAction(dialog, {
    title: '确认拿货',
    content: `确认向【${group.vendor_name}】确认拿货 ${targets.length} 笔，合计 ¥${totalAmount.toFixed(2)}？确认后将自动挂供应商应付并重算订单利润`,
    confirmText: '确认拿货',
    cancelText: '取消',
    onConfirm: async () => {
      if (rowLoading) confirmingRows.value[rowId!] = true
      else confirmingGroups.value[key] = true
      try {
        const result = await purchaseApi.batchConfirmPickups(
          targets.map((item) => ({ order_item_id: item.order_item_id, unit_cost: pickupCostOf(item) })),
        )
        message.success(`已确认 ${result.confirmed_count} 笔，合计 ¥${result.total_amount}`)
        for (const item of targets) delete pickupCostEdits.value[item.order_item_id]
        receiptsDirty.value = true
        await loadPickups()
      } finally {
        if (rowLoading) delete confirmingRows.value[rowId!]
        else delete confirmingGroups.value[key]
      }
    },
  })
}

// ---------- 进货记录 ----------
function openCreate() {
  createVendorId.value = 0
  createRemark.value = ''
  paidNow.value = false
  payAmount.value = ''
  formItems.value = [blank()]
  createVisible.value = true
}

function openReturn() {
  returnVendorId.value = null
  returnRemark.value = ''
  returnItems.value = [blank()]
  returnVisible.value = true
}

function openCorrection(receipt: PurchaseReceipt, item: PurchaseReceipt['items'][number]) {
  correctReceiptId.value = receipt.id
  correctVersion.value = receipt.version
  correctSourceType.value = receipt.source_type
  correctItemId.value = item.id
  correctItemLabel.value = item.sku_name || `${item.spu_name}（${item.base_unit}）`
  correctOriginalCost.value = item.unit_cost
  correctVendorId.value = receipt.vendor_id
  correctCost.value = item.unit_cost
  correctReason.value = ''
  correctVisible.value = true
}

function openPickupCorrection(group: VendorPickupGroup, item: VendorPickupItem) {
  if (
    item.purchase_receipt_id == null ||
    item.purchase_receipt_version == null ||
    item.purchase_receipt_item_id == null
  ) {
    return
  }
  correctReceiptId.value = item.purchase_receipt_id
  correctVersion.value = item.purchase_receipt_version
  correctSourceType.value = 'order'
  correctItemId.value = item.purchase_receipt_item_id
  correctItemLabel.value = item.sku_name || `${item.spu_name}（${item.base_unit}）`
  correctOriginalCost.value = item.unit_cost
  correctVendorId.value = group.vendor_id
  correctCost.value = item.unit_cost
  correctReason.value = ''
  correctVisible.value = true
}

async function saveCorrection() {
  if (correctReceiptId.value == null || correctItemId.value == null) return
  if (!COST_PATTERN.test(correctCost.value) || !correctReason.value.trim()) {
    message.warning('请填写有效进价和更正原因')
    return
  }
  saving.value = true
  try {
    await purchaseApi.update(correctReceiptId.value, {
      version: correctVersion.value,
      item_id: correctItemId.value,
      vendor_id: correctVendorId.value,
      unit_cost: correctCost.value,
      reason: correctReason.value.trim(),
    })
    correctVisible.value = false
    message.success('已更正并重算应付/利润')
    await loadPickups()
    if (activeTab.value === 'receipts') await load()
    else receiptsDirty.value = true
  } finally {
    saving.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const result = await purchaseApi.list({
      page: page.value,
      page_size: pageSize.value,
      source_type: sourceFilter.value || undefined,
      status: statusFilter.value || undefined,
      vendor_id: vendorFilter.value ?? undefined,
      spu_id: spuFilter.value || undefined,
      date_from: dateRange.value ? dayjs(dateRange.value[0]).format('YYYY-MM-DD') : undefined,
      date_to: dateRange.value ? dayjs(dateRange.value[1]).format('YYYY-MM-DD') : undefined,
    })
    receipts.value = result.items
    total.value = result.total
  } finally {
    loading.value = false
  }
}

function resetPage() {
  page.value = 1
  void load()
}

function onPageChange(p: number) {
  page.value = p
  void load()
}

function onPageSizeChange(s: number) {
  pageSize.value = s
  page.value = 1
  void load()
}

async function confirmDraft(row: PurchaseReceipt) {
  await purchaseApi.confirm(row.id, row.version)
  message.success('进货已确认')
  await Promise.all([load(), loadPickups()])
}

async function save() {
  if (
    formItems.value.some(
      (row) =>
        (row.mode === 'spu' ? !row.spu_id : !row.sku_id) ||
        Number(row.quantity) <= 0 ||
        !COST_PATTERN.test(row.unit_cost),
    )
  ) {
    message.warning('请填好商品、数量和实际进价')
    return
  }
  saving.value = true
  try {
    const receipt = await purchaseApi.create({
      source_type: 'stock',
      vendor_id: createVendorId.value,
      remark: createRemark.value.trim() || undefined,
      items: formItems.value.map((row) => ({
        spu_id: row.mode === 'spu' ? row.spu_id! : undefined,
        sku_id: row.mode === 'sku' ? row.sku_id! : null,
        quantity: row.quantity,
        unit_cost: row.unit_cost,
        update_cost: row.mode === 'sku' ? row.update_cost : false,
      })),
    })
    const payment =
      createVendorId.value > 0 && paidNow.value
        ? { method: payMethod.value, amount: payAmount.value.trim() || receipt.total_amount }
        : undefined
    await purchaseApi.confirm(receipt.id, receipt.version, payment)
    createVisible.value = false
    message.success('采购已入库')
    await Promise.all([load(), loadPickups()])
  } finally {
    saving.value = false
  }
}

async function saveDraft() {
  if (
    formItems.value.some(
      (row) =>
        (row.mode === 'spu' ? !row.spu_id : !row.sku_id) ||
        Number(row.quantity) <= 0 ||
        !COST_PATTERN.test(row.unit_cost),
    )
  ) {
    message.warning('请填好商品、数量和实际进价')
    return
  }
  saving.value = true
  try {
    await purchaseApi.create({
      source_type: 'stock',
      vendor_id: createVendorId.value,
      remark: createRemark.value.trim() || undefined,
      items: formItems.value.map((row) => ({
        spu_id: row.mode === 'spu' ? row.spu_id! : undefined,
        sku_id: row.mode === 'sku' ? row.sku_id! : null,
        quantity: row.quantity,
        unit_cost: row.unit_cost,
        update_cost: row.mode === 'sku' ? row.update_cost : false,
      })),
    })
    createVisible.value = false
    message.success('草稿已保存')
    await Promise.all([load(), loadPickups()])
  } finally {
    saving.value = false
  }
}

async function saveReturn() {
  if (!returnVendorId.value) {
    message.warning('请选择退回的目标供应商')
    return
  }
  if (returnItems.value.some(row => !row.stockAction)) {
    message.warning('请逐行选择是否扣自有库存')
    return
  }
  if (
    returnItems.value.some(
      (row) =>
        (row.mode === 'spu' ? !row.spu_id : !row.sku_id) ||
        Number(row.quantity) <= 0 ||
        !COST_PATTERN.test(row.unit_cost),
    )
  ) {
    message.warning('请填好退货商品、数量和退货单价')
    return
  }
  saving.value = true
  try {
    await purchaseApi.createReturn({
      vendor_id: returnVendorId.value,
      remark: returnRemark.value.trim() || undefined,
      items: returnItems.value.map((row) => ({
        deduct_stock: row.stockAction === 'deduct',
        spu_id: row.mode === 'spu' ? row.spu_id! : undefined,
        sku_id: row.mode === 'sku' ? row.sku_id! : null,
        quantity: row.quantity,
        unit_cost: row.unit_cost,
      })),
    })
    returnVisible.value = false
    message.success('已记录退回供应商并冲减应付')
    await Promise.all([load(), loadPickups()])
  } finally {
    saving.value = false
  }
}

watch(activeTab, (tab) => {
  if (tab === 'receipts' && receiptsDirty.value) {
    receiptsDirty.value = false
    resetPage()
  }
})

onMounted(async () => {
  await Promise.all([load(), loadPickups()])
  const [spus, skus, vendors] = await Promise.all([
    fetchAllPages<ProductSPU>((p) => productApi.spus({ page: p, page_size: 50 })),
    fetchAllPages<ProductSKU>((p) => productApi.allSkus({ page: p, page_size: 50 })),
    fetchAllPages<Vendor>((p) => vendorApi.list({ page: p, page_size: 50 })),
  ])
  spuOptions.value = spus.map((s) => ({ label: `${s.name}（${s.base_unit || '斤'}）`, value: s.id }))
  skuOptions.value = skus.map((sku) => ({
    label: `${sku.spu_name || `#${sku.spu_id}`} ${Object.values(sku.specs || {}).join(' ')}`,
    value: sku.id,
  }))
  realVendorOptions.value = vendors.map((v) => ({ label: v.name, value: v.id }))
})
</script>

<style scoped>
.purchase-receipts-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

.filter-card {
  flex-shrink: 0;
  z-index: 10;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
}

.filter-card .page-header {
  margin-bottom: 8px;
}

.page-tabs {
  margin-bottom: 8px;
}

.filter-card .filter-bar {
  margin-bottom: 0;
}

.table-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.receipts-table {
  flex: 1;
  min-height: 0;
  height: 100%;
}

.pickup-spin,
.pickup-spin :deep(.n-spin-container),
.pickup-spin :deep(.n-spin-content) {
  flex: 1;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.pickup-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.pickup-summary {
  color: var(--text-3);
  font-size: 13px;
}

.pagination-footer {
  flex-shrink: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 -2px 10px rgba(15, 23, 42, 0.06);
}

.result-count {
  font-size: 12px;
  color: var(--text-3);
}

.purchase-row {
  display: grid;
  grid-template-columns: 96px 2.2fr 1fr 1fr auto auto;
  gap: 8px;
  align-items: center;
  margin: 10px 0;
}
.return-row {
  display: grid;
  grid-template-columns: 92px 2fr 1fr 1fr 132px auto;
  gap: 8px;
  align-items: center;
  margin: 10px 0;
}
.pickup-group-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.pickup-date {
  font-family: monospace;
  font-size: 13px;
}
.pickup-order-no {
  font-family: monospace;
}
.money {
  color: var(--danger);
}
</style>
