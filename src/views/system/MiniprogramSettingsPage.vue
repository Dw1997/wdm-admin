<template>
  <div class="page-container miniprogram-settings-page">
    <div class="card-section global-card">
      <div class="page-header">
        <h2 class="page-title">小程序微信在线支付（全局总开关）</h2>
        <div class="global-toggle">
          <n-tag :type="onlinePayEnabled ? 'success' : 'error'" :bordered="false">
            {{ onlinePayEnabled ? '已开启' : '已全部关闭' }}
          </n-tag>
          <n-switch :value="onlinePayEnabled" :loading="globalUpdating" @update:value="onGlobalChange" />
        </div>
      </div>
      <p class="toggle-desc">
        关闭后所有客户在小程序均不可使用微信在线支付，仅支持记账下单；各客户独立开关会保留，重新开启总开关后恢复。
      </p>
    </div>

    <div class="card-section customer-card">
      <div class="page-header">
        <h2 class="page-title">客户线上支付管理</h2>
        <div class="stat-tags">
          <n-tag :bordered="false">总客户数 {{ totalCount }}</n-tag>
          <n-tag type="success" :bordered="false">已开通 {{ onCount }}</n-tag>
          <n-tag type="error" :bordered="false">已关闭 {{ offCount }}</n-tag>
        </div>
      </div>
      <n-alert v-if="!onlinePayEnabled" type="warning" :bordered="false" style="margin-bottom: 16px">
        全局线上支付已关闭，下方单客户配置暂不生效
      </n-alert>
      <div class="filter-bar">
        <n-input
          v-model:value="keyword"
          placeholder="客户名 / 手机号 / 联系人"
          clearable
          style="width: 240px"
          @keyup.enter="onSearch"
        />
        <n-select v-model:value="payFilter" :options="payFilterOptions" style="width: 150px" />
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
          :scroll-x="860"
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
import { NSwitch, NTag, useMessage, useDialog, type DataTableColumns, type SelectOption } from 'naive-ui'
import { adminCustomerApi, systemSettingApi, fetchAllPages, PAGE_SIZE } from '@/api'
import { formatPhone } from '@/utils/format'
import { confirmAction } from '@/utils/confirm'
import type { AdminCustomer, SystemSettingItem } from '@/types'

const message = useMessage()
const dialog = useDialog()

const SETTING_KEY = 'miniprogram_online_pay_enabled'

const onlinePayEnabled = ref(true)
const globalUpdating = ref(false)
const loading = ref(false)
const customers = ref<AdminCustomer[]>([])
const toggling = ref<Record<number, boolean>>({})

const keyword = ref('')
const payFilter = ref<string | null>('all')
const page = ref(1)
const pageSize = ref(20)
const payFilterOptions: SelectOption[] = [
  { label: '全部', value: 'all' },
  { label: '已开启', value: 'on' },
  { label: '已关闭', value: 'off' },
]

function settingBool(item: SystemSettingItem | undefined, fallback: boolean): boolean {
  const v = item?.value
  if (v === undefined || v === null) return fallback
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return v.toLowerCase() !== 'false' && v !== '0'
  return Boolean(v)
}

async function loadSetting() {
  const items = await systemSettingApi.list()
  onlinePayEnabled.value = settingBool(items.find((i) => i.key === SETTING_KEY), true)
}

async function applyGlobal(value: boolean) {
  globalUpdating.value = true
  try {
    await systemSettingApi.update(SETTING_KEY, value)
    onlinePayEnabled.value = value
    message.success(value ? '已开启全局线上支付' : '已关闭全局线上支付')
  } finally {
    globalUpdating.value = false
  }
}

function onGlobalChange(value: boolean) {
  if (value) {
    void applyGlobal(true)
    return
  }
  confirmAction(dialog, {
    title: '关闭线上支付',
    content: '关闭后全部客户将无法在线支付，仅支持记账下单。单客户设置会保留，重新开启后恢复。确定关闭？',
    confirmText: '确定关闭',
    cancelText: '取消',
    danger: true,
    onConfirm: () => applyGlobal(false),
  })
}

async function reloadCustomers() {
  loading.value = true
  try {
    const all = await fetchAllPages((page) => adminCustomerApi.list({ page, page_size: PAGE_SIZE }))
    customers.value = all.filter((c) => !c.is_system)
  } finally {
    loading.value = false
  }
}

const totalCount = computed(() => customers.value.length)
const onCount = computed(() => customers.value.filter((c) => c.online_pay_enabled ?? true).length)
const offCount = computed(() => totalCount.value - onCount.value)

const filteredCustomers = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return customers.value.filter((c) => {
    const enabled = c.online_pay_enabled ?? true
    if (payFilter.value === 'on' && !enabled) return false
    if (payFilter.value === 'off' && enabled) return false
    if (!kw) return true
    return [c.name, c.phone, c.contact_name]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(kw))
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

watch([keyword, payFilter], () => {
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

async function onTogglePay(row: AdminCustomer, value: boolean) {
  if (toggling.value[row.id]) return
  const prev = row.online_pay_enabled ?? true
  row.online_pay_enabled = value
  toggling.value = { ...toggling.value, [row.id]: true }
  try {
    await adminCustomerApi.update(row.id, { online_pay_enabled: value })
    message.success(value ? `已为「${row.name}」开通线上支付` : `已关闭「${row.name}」的线上支付`)
  } catch {
    row.online_pay_enabled = prev
    message.error('切换失败，已还原')
  } finally {
    const next = { ...toggling.value }
    delete next[row.id]
    toggling.value = next
  }
}

const columns = computed<DataTableColumns<AdminCustomer>>(() => {
  const togglingMap = toggling.value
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
      title: '线上支付',
      key: 'online_pay_enabled',
      width: 120,
      render: (r) =>
        h(
          NSwitch,
          {
            value: r.online_pay_enabled ?? true,
            loading: !!togglingMap[r.id],
            'onUpdate:value': (val: boolean) => onTogglePay(r, val),
          },
          { checked: () => '开', unchecked: () => '关' },
        ),
    },
  ]
})

onMounted(() => {
  void loadSetting()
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
.global-card {
  flex-shrink: 0;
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
  color: var(--text-3, #64748b);
}
.stat-tags {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
