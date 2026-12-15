<template>
  <div class="page-container miniprogram-settings-page">
    <div class="store-switches-grid">
      <div class="card-section global-card">
        <div class="page-header">
          <h2 class="page-title">立即微信支付（全店开关）</h2>
          <div class="global-toggle">
            <n-tag :type="wxpayEnabled ? 'success' : 'default'" :bordered="false">
              {{ wxpayEnabled ? '已开启' : '已关闭' }}
            </n-tag>
            <n-tooltip :disabled="!wxpayLocked">
              <template #trigger>
                <n-switch
                  :value="wxpayEnabled"
                  :disabled="wxpayLocked"
                  :loading="updatingKey === WXPAY_KEY"
                  @update:value="(v: boolean) => onGlobalChange(WXPAY_KEY, v)"
                />
              </template>
              两个结算方式至少保留一个
            </n-tooltip>
          </div>
        </div>
        <p class="toggle-desc">
          控制小程序微信支付功能（含确认订单页立即支付与历史订单在线付款）；关闭后未单独设置的客户仅能记账下单且不显示微信支付入口。
        </p>
      </div>

      <div class="card-section global-card">
        <div class="page-header">
          <h2 class="page-title">记账下单（全店开关）</h2>
          <div class="global-toggle">
            <n-tag :type="creditEnabled ? 'success' : 'default'" :bordered="false">
              {{ creditEnabled ? '已开启' : '已关闭' }}
            </n-tag>
            <n-tooltip :disabled="!creditLocked">
              <template #trigger>
                <n-switch
                  :value="creditEnabled"
                  :disabled="creditLocked"
                  :loading="updatingKey === CREDIT_KEY"
                  @update:value="(v: boolean) => onGlobalChange(CREDIT_KEY, v)"
                />
              </template>
              两个结算方式至少保留一个
            </n-tooltip>
          </div>
        </div>
        <p class="toggle-desc">
          控制确认订单页能否选「记账下单」；关闭后未单独设置的客户只能先微信支付再生成订单。
        </p>
      </div>
    </div>

    <div class="card-section customer-card">
      <div class="page-header">
        <h2 class="page-title">客户结算方式管理</h2>
        <div class="stat-tags">
          <n-tag :bordered="false">总客户数 {{ totalCount }}</n-tag>
          <n-tag :bordered="false">跟随全店 {{ followCount }}</n-tag>
          <n-tag type="success" :bordered="false">两种都开 {{ bothCount }}</n-tag>
          <n-tag type="info" :bordered="false">只用微信支付 {{ wxpayOnlyCount }}</n-tag>
          <n-tag type="warning" :bordered="false">只用记账 {{ creditOnlyCount }}</n-tag>
        </div>
      </div>
      <n-alert v-if="storeNotice" type="warning" :bordered="false" style="margin-bottom: 16px">
        {{ storeNotice }}
      </n-alert>
      <div class="filter-bar">
        <n-input
          v-model:value="keyword"
          placeholder="客户名 / 手机号 / 联系人"
          clearable
          style="width: 240px"
          @keyup.enter="onSearch"
        />
        <n-select v-model:value="modeFilter" :options="modeFilterOptions" style="width: 160px" />
        <n-button :loading="loading" @click="reloadCustomers">刷新</n-button>
      </div>
      <div class="table-wrap">
        <n-data-table
          :columns="columns"
          :data="pagedCustomers"
          :loading="loading"
          :bordered="false"
          size="small"
          :row-key="(r: AdminCustomer) => r.id"
          :scroll-x="880"
          flex-height
          style="height: 100%"
        />
      </div>
    </div>

    <div class="pagination-footer">
      <span class="result-count">共 {{ filteredCustomers.length }} 位客户</span>
      <n-pagination
        v-model:page="page"
        v-model:page-size="pageSize"
        :item-count="filteredCustomers.length"
        :page-sizes="[20, 50, 100]"
        show-size-picker
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { h, ref, computed, watch, onMounted } from 'vue'
import { NSelect, NTag, useMessage, useDialog, type DataTableColumns, type SelectOption } from 'naive-ui'
import { adminCustomerApi, systemSettingApi, fetchAllPages, PAGE_SIZE } from '@/api'
import { formatPhone } from '@/utils/format'
import { matchAnyPinyin } from '@/utils/pinyin'
import { confirmAction } from '@/utils/confirm'
import type { AdminCustomer, CheckoutPayMode, SystemSettingItem } from '@/types'

type ModeSelectValue = 'follow' | CheckoutPayMode

const message = useMessage()
const dialog = useDialog()

const WXPAY_KEY = 'miniprogram_checkout_wxpay_enabled'
const CREDIT_KEY = 'miniprogram_checkout_credit_enabled'

const wxpayEnabled = ref(true)
const creditEnabled = ref(true)
const updatingKey = ref<string | null>(null)
const loading = ref(false)
const customers = ref<AdminCustomer[]>([])
const savingMap = ref<Record<number, boolean>>({})

const keyword = ref('')
const modeFilter = ref<'all' | ModeSelectValue>('all')
const page = ref(1)
const pageSize = ref(20)

const modeOptions: SelectOption[] = [
  { label: '跟随全店', value: 'follow' },
  { label: '两种都开', value: 'both' },
  { label: '只用微信支付', value: 'wxpay_only' },
  { label: '只用记账', value: 'credit_only' },
]

const modeFilterOptions: SelectOption[] = [
  { label: '全部', value: 'all' },
  ...modeOptions,
]

const MODE_LABEL: Record<ModeSelectValue, string> = {
  follow: '跟随全店',
  both: '两种都开',
  wxpay_only: '只用微信支付',
  credit_only: '只用记账',
}

const wxpayLocked = computed(() => wxpayEnabled.value && !creditEnabled.value)
const creditLocked = computed(() => creditEnabled.value && !wxpayEnabled.value)

const storeNotice = computed(() => {
  if (!wxpayEnabled.value) {
    return '全店已关闭「立即微信支付」，未单独设置的客户将跟随全店（仅记账下单）；单个客户可选择其他方式覆盖。'
  }
  if (!creditEnabled.value) {
    return '全店已关闭「记账下单」，未单独设置的客户将跟随全店（仅微信支付）；单个客户可选择其他方式覆盖。'
  }
  return ''
})

function settingBool(item: SystemSettingItem | undefined, fallback: boolean): boolean {
  const v = item?.value
  if (v === undefined || v === null) return fallback
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return v.toLowerCase() !== 'false' && v !== '0'
  return Boolean(v)
}

async function loadSettings() {
  const items = await systemSettingApi.list()
  wxpayEnabled.value = settingBool(items.find((i) => i.key === WXPAY_KEY), true)
  creditEnabled.value = settingBool(items.find((i) => i.key === CREDIT_KEY), true)
}

async function applyGlobal(key: string, value: boolean) {
  updatingKey.value = key
  try {
    await systemSettingApi.update(key, value)
    if (key === WXPAY_KEY) {
      wxpayEnabled.value = value
      message.success(value ? '已开启全店立即微信支付' : '已关闭全店立即微信支付')
    } else {
      creditEnabled.value = value
      message.success(value ? '已开启全店记账下单' : '已关闭全店记账下单')
    }
  } finally {
    updatingKey.value = null
  }
}

function onGlobalChange(key: string, value: boolean) {
  if (!value) {
    const otherEnabled = key === WXPAY_KEY ? creditEnabled.value : wxpayEnabled.value
    if (!otherEnabled) {
      message.warning('两个结算方式至少保留一个')
      return
    }
    const isWxpay = key === WXPAY_KEY
    confirmAction(dialog, {
      title: isWxpay ? '关闭立即微信支付' : '关闭记账下单',
      content: isWxpay
        ? '关闭后未单独设置的客户在小程序中将无法使用微信支付（含历史订单付款入口），确定关闭？'
        : '关闭后未单独设置的客户在确认订单页将不能记账，确定关闭？',
      confirmText: '确定关闭',
      cancelText: '取消',
      danger: true,
      onConfirm: () => applyGlobal(key, false),
    })
    return
  }
  void applyGlobal(key, true)
}

async function reloadCustomers() {
  loading.value = true
  try {
    const all = await fetchAllPages((p) => adminCustomerApi.list({ page: p, page_size: PAGE_SIZE }))
    customers.value = all.filter((c) => !c.is_system)
  } finally {
    loading.value = false
  }
}

function rowMode(c: AdminCustomer): ModeSelectValue {
  return c.checkout_pay_mode ?? 'follow'
}

const totalCount = computed(() => customers.value.length)
const followCount = computed(() => customers.value.filter((c) => !c.checkout_pay_mode).length)
const bothCount = computed(() => customers.value.filter((c) => c.checkout_pay_mode === 'both').length)
const wxpayOnlyCount = computed(() => customers.value.filter((c) => c.checkout_pay_mode === 'wxpay_only').length)
const creditOnlyCount = computed(() => customers.value.filter((c) => c.checkout_pay_mode === 'credit_only').length)

const filteredCustomers = computed(() => {
  const kw = keyword.value.trim()
  return customers.value.filter((c) => {
    if (modeFilter.value !== 'all' && rowMode(c) !== modeFilter.value) return false
    if (!kw) return true
    return matchAnyPinyin([c.name, c.phone, c.contact_name], kw)
  })
})

function onSearch() {
  keyword.value = keyword.value.trim()
}

const totalPages = computed(() => Math.max(1, Math.ceil(filteredCustomers.value.length / pageSize.value)))

const pagedCustomers = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return filteredCustomers.value.slice(start, start + pageSize.value)
})

watch([keyword, modeFilter], () => {
  page.value = 1
})

watch([filteredCustomers, pageSize], () => {
  if (page.value > totalPages.value) page.value = totalPages.value
})

const CUSTOMER_STATUS_META: Record<string, { label: string; type: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error' }> = {
  pending: { label: '待审核', type: 'warning' },
  active: { label: '正常', type: 'success' },
  order_disabled: { label: '禁止下单', type: 'warning' },
  login_disabled: { label: '禁止登录', type: 'error' },
}

async function onChangeMode(row: AdminCustomer, val: ModeSelectValue) {
  if (savingMap.value[row.id]) return
  const prev = row.checkout_pay_mode ?? null
  const nextVal: CheckoutPayMode | null = val === 'follow' ? null : val
  if (prev === nextVal) return
  row.checkout_pay_mode = nextVal
  savingMap.value = { ...savingMap.value, [row.id]: true }
  try {
    await adminCustomerApi.update(row.id, { checkout_pay_mode: nextVal })
    message.success(`已将「${row.name}」设为「${MODE_LABEL[val]}」`)
  } catch {
    row.checkout_pay_mode = prev
    message.error('修改失败，已还原')
  } finally {
    const next = { ...savingMap.value }
    delete next[row.id]
    savingMap.value = next
  }
}

const columns = computed<DataTableColumns<AdminCustomer>>(() => {
  const map = savingMap.value
  return [
    { title: '客户名称', key: 'name', minWidth: 150, ellipsis: { tooltip: true } },
    { title: '联系人', key: 'contact_name', width: 100, render: (r) => r.contact_name || '—' },
    { title: '手机号', key: 'phone', width: 130, render: (r) => formatPhone(r.phone ?? undefined) || '—' },
    {
      title: '归属销售',
      key: 'sales_name',
      width: 130,
      render: (r) => (r.sales_name ? (r.sales_is_admin ? `管理员·${r.sales_name}` : r.sales_name) : '—'),
    },
    {
      title: '客户状态',
      key: 'status',
      width: 100,
      render: (r) => {
        const meta = CUSTOMER_STATUS_META[r.status] ?? { label: r.status, type: 'default' as const }
        return h(NTag, { size: 'small', type: meta.type }, { default: () => meta.label })
      },
    },
    {
      title: '结算方式',
      key: 'checkout_pay_mode',
      width: 160,
      render: (r) =>
        h(NSelect, {
          size: 'small',
          value: rowMode(r),
          options: modeOptions,
          loading: !!map[r.id],
          disabled: !!map[r.id],
          'onUpdate:value': (val: ModeSelectValue) => onChangeMode(r, val),
        }),
    },
  ]
})

onMounted(() => {
  void loadSettings()
  void reloadCustomers()
})
</script>

<style scoped>
.miniprogram-settings-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}
.store-switches-grid {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.global-card {
  margin-bottom: 0;
}
.customer-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  margin-bottom: 0;
}
.customer-card .page-header,
.customer-card .filter-bar {
  flex-shrink: 0;
}
.customer-card :deep(.n-alert) {
  flex-shrink: 0;
}
.table-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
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
.global-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
}
.toggle-desc {
  margin: 0;
  font-size: 13px;
  color: var(--text-3);
  line-height: 1.6;
}
.stat-tags {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 900px) {
  .store-switches-grid {
    grid-template-columns: 1fr;
  }
}
</style>
