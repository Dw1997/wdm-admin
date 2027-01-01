<template>
  <section :class="['bills', side]">
    <div class="title">
      <strong>{{ left ? '我找他进货' : '他找我进货' }}</strong>
      <span>{{ left ? '应付' : '应收' }} ¥{{ money(balance) }}</span>
    </div>
    <n-empty v-if="!left && !customerId" description="请选择关联客户，或仅在左侧登记付款" />
    <template v-else>
      <div class="filters">
        <n-input v-model:value="keyword" placeholder="搜索单号" clearable size="small" />
        <n-date-picker v-model:value="dates" type="daterange" clearable size="small" />
      </div>
      <small v-if="Number(pending) !== Number(balance)">
        单据未结 ¥{{ money(pending) }}，与账户相差 ¥{{ money(Number(pending) - Number(balance)) }}，请核对未分配款项
      </small>
      <div class="tools">
        <label><input type="checkbox" :disabled="!rows.length || selectedOnly" :checked="all" @change="togglePage"> 本页全选</label>
        <n-checkbox v-model:checked="selectedOnly">只看已选 ({{ selected.length }})</n-checkbox>
        <n-button text @click="selected = []">清空选择</n-button>
      </div>
      <div class="list">
        <n-spin v-if="loading" size="small" />
        <n-empty v-else-if="!visible.length" :description="selectedOnly ? '本次未选单' : '没有未结单据'" />
        <div v-for="bill in visible" :key="bill.id" class="bill-row" :class="{ checked: chosen.has(bill.id) }">
          <div class="line">
            <input type="checkbox" :aria-label="bill.no" :checked="chosen.has(bill.id)" @change="toggle(bill)">
            <n-button text type="primary" @click="details(bill)">{{ left ? '#' : '' }}{{ bill.no }}</n-button>
            <span>{{ dayjs(bill.date).format('YYYY-MM-DD') }}</span>
            <span v-if="bill.source_order_id">订单 #{{ bill.source_order_id }}</span>
            <span v-if="bill.due_date">到期 {{ bill.due_date }}</span>
            <b>未结 ¥{{ money(bill.pending) }}</b>
          </div>
          <div class="line minor">
            单额 {{ money(bill.total) }} · 已{{ left ? '付' : '收' }} {{ money(bill.paid) }} · 已抵 {{ money(bill.offset) }}
            · 其他冲减 {{ money(Number(bill.total) - Number(bill.paid) - Number(bill.offset) - Number(bill.pending)) }}
          </div>
          <div v-if="chosen.has(bill.id)" class="line">
            本次
            <n-input-number size="small" :value="chosen.get(bill.id)!.value" :min="0" :max="Number(bill.pending)"
              :precision="2" :show-button="false" style="width:110px" @update:value="v => chosen.get(bill.id)!.value = v" />
            <template v-if="allocation.has(bill.id)">
              抵 {{ allocation.get(bill.id)!.offset }} · {{ left ? '付' : '收' }} {{ allocation.get(bill.id)!.transfer }}
              <b>余 {{ allocation.get(bill.id)!.after }}</b>
            </template>
          </div>
        </div>
      </div>
      <n-pagination v-if="!selectedOnly && total > 20" v-model:page="page" :item-count="total" :page-size="20" :page-slot="5" size="small" />
    </template>
    <n-modal v-model:show="showDetail" preset="card" title="商品明细" style="width: 520px">
      <p v-for="item in items" :key="item.id">{{ item.spu_name }} × {{ item.quantity }}　¥{{ money(item.amount) }}</p>
    </n-modal>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { vendorApi, purchaseApi, orderApi } from '@/api'
import type { SettlementBill, SettlementSide, SettlementLine } from '@/types'

const props = defineProps<{ side: SettlementSide; vendorId: number; customerId: number | null; lines: SettlementLine[] }>()
const selected = defineModel<{ bill: SettlementBill; value: number | null }[]>({ required: true })
const left = computed(() => props.side === 'purchase')
const chosen = computed(() => new Map(selected.value.map(x => [x.bill.id, x])))
const allocation = computed(() => new Map(props.lines.filter(x => x.side === props.side).map(x => [x.id, x])))
const keyword = ref('')
const dates = ref<[number, number] | null>(null)
const selectedOnly = ref(false)
const page = ref(1)
const total = ref(0)
const rows = ref<SettlementBill[]>([])
const balance = ref('0')
const pending = ref('0')
const loading = ref(false)
const money = (n: string | number) => Number(n).toFixed(2)
const visible = computed(() => selectedOnly.value ? selected.value.map(x => x.bill) : rows.value)
const all = computed(() => !!rows.value.length && rows.value.every(x => chosen.value.has(x.id)))
const items = ref<{ id: number; spu_name: string; quantity: number | string; amount: number | string }[]>([])
const showDetail = ref(false)
async function details(bill: SettlementBill) {
  items.value = (await (left.value ? purchaseApi.get(bill.id) : orderApi.get(bill.id))).items
  showDetail.value = true
}
function toggle(bill: SettlementBill) {
  if (chosen.value.has(bill.id)) selected.value = selected.value.filter(x => x.bill.id !== bill.id)
  else selected.value.push({ bill, value: Number(bill.pending) })
}
function togglePage() {
  const remove = all.value
  for (const bill of rows.value) if (chosen.value.has(bill.id) === remove) toggle(bill)
}
watch([keyword, dates], () => { page.value = 1 })
watch([page, keyword, dates], (_, __, cleanup) => {
  if (!left.value && !props.customerId) return
  let stale = false
  rows.value = []
  loading.value = true
  const timer = setTimeout(async () => {
    try {
      const data = await vendorApi.bills(props.vendorId, {
        side: props.side, customer_id: props.customerId ?? undefined, page: page.value, keyword: keyword.value || undefined,
        date_from: dates.value ? dayjs(dates.value[0]).format('YYYY-MM-DD') : undefined,
        date_to: dates.value ? dayjs(dates.value[1]).format('YYYY-MM-DD') : undefined,
      })
      if (stale) return
      rows.value = data.items
      total.value = data.total
      balance.value = data.balance
      pending.value = data.pending_total
    } catch { /* 接口层提示 */ } finally {
      if (!stale) loading.value = false
    }
  }, 180)
  cleanup(() => { stale = true; clearTimeout(timer) })
}, { immediate: true })
</script>

<style scoped>
.bills { display:flex; flex-direction:column; gap:12px; padding:16px; border:1px solid #e2e8f0; border-radius:10px; min-width:0; min-height:0 }
.title,.filters,.tools,.line { display:flex; align-items:center; gap:10px }
.title,.tools { justify-content:space-between }
.title { font-size:16px; color:#b45309 }
.sale .title { color:#047857 }
.tools,.minor { color:#64748b; font-size:13px }
.filters > * { min-width:0 }
.filters :deep(.n-date-picker) { flex: 1.7 }
.filters :deep(.n-input) { flex:1 }
.list { flex:1; overflow:auto }
.bill-row { padding:12px 10px; border-bottom:1px solid #e2e8f0 }
.checked { background:#fff7ed }
.sale .checked { background:#ecfdf5 }
.line { flex-wrap:wrap; font-variant-numeric:tabular-nums; font-size:13px }
.line + .line { margin-top:7px }
.line b { margin-left:auto }
small { color:#b45309 }
input { accent-color:#dc2626 }
</style>
