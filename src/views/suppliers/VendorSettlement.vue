<template>
  <n-modal :show="true" :mask-closable="false" :close-on-esc="false" preset="card" :closable="false"
    style="width:min(1440px,97vw)" :content-style="{ padding: '18px' }">
    <div class="work" :inert="saving">
      <header>
        <strong>手动平账　{{ account.vendor_name }}</strong>
        <n-select :value="customerId" :options="account.linked_customers.map(c => ({ label: c.name, value: c.id }))"
          style="width:220px" placeholder="选择关联客户" clearable @update:value="changeCustomer" />
        <n-button @click="close">返回供应商往来</n-button>
      </header>
      <div :key="revision" class="sides">
        <SettlementBills v-model="purchases" side="purchase" :vendor-id="account.vendor_id" :customer-id="null" :lines="preview?.lines || []" />
        <SettlementBills v-model="sales" side="sale" :vendor-id="account.vendor_id" :customer-id="customerId" :key="customerId ?? 0" :lines="preview?.lines || []" />
      </div>
      <footer>
        <div class="bar summary">
          <b>我找他进货 ¥{{ left.toFixed(2) }}</b>
          <b>他找我进货 ¥{{ right.toFixed(2) }}</b>
          <span>互抵 ¥{{ preview?.amount ?? '—' }}</span>
          <strong>{{ diff ? (diff > 0 ? '我应付' : '我应收') + ' ¥' + Math.abs(diff).toFixed(2) : '无需补差' }}</strong>
        </div>
        <div class="bar">
          <n-radio-group v-model:value="direction">
            <n-radio-button v-for="(name, key) in SETTLEMENT_DIRECTION" :key="key" :value="key">{{ name }}</n-radio-button>
          </n-radio-group>
          <template v-if="direction !== 'none'">
            <n-input-number v-model:value="transfer" :precision="2" :min="0" :show-button="false" placeholder="实际金额" style="width:138px" />
            <n-button text type="primary" @click="transfer = Math.abs(diff)">填入全部差额</n-button>
            <n-select v-model:value="method" :options="methods" style="width:114px" />
            <n-date-picker v-model:value="paidAt" clearable type="datetime" placeholder="默认现在" style="width:210px" />
          </template>
          <n-input v-model:value="remark" maxlength="200" placeholder="备注（可选）" style="max-width:200px" />
        </div>
        <div class="bar">
          <span v-if="error" class="error">{{ error }}</span>
          <span v-else-if="preview">{{ summary }}</span>
          <span v-else>{{ busy ? '正在核对单据…' : '请选择需要平账的单据' }}</span>
          <n-button style="margin-left:auto" @click="close">取消</n-button>
          <n-button type="primary" :loading="saving" :disabled="!preview || busy" @click="confirming = true">确认平账</n-button>
        </div>
        <small>仅登记已经发生的收付款，不会发起转账。未付清的部分继续挂账。</small>
      </footer>
    </div>
    <n-modal v-model:show="confirming" preset="card" title="核对本次平账" style="width:520px" :mask-closable="false" :closable="!saving" :close-on-esc="!saving">
      <template v-if="preview">
        <p>{{ account.vendor_name }} · {{ account.linked_customers.find(c => c.id === customerId)?.name || '仅付款' }}</p>
        <p>进货单 {{ purchases.length }} 张，销售单 {{ sales.length }} 张，互抵 ¥{{ preview.amount }}</p>
        <p><strong>{{ SETTLEMENT_DIRECTION[direction] }} ¥{{ payload.transfer }}</strong></p>
        <p>{{ summary }}</p>
        <n-space justify="end">
          <n-button :disabled="saving" @click="confirming = false">返回核对</n-button>
          <n-button type="primary" :loading="saving" @click="submit">确认登记</n-button>
        </n-space>
      </template>
    </n-modal>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { vendorApi } from '@/api'
import type { SettlementBill, SettlementRequest, SettlementPreview, TransferDirection, VendorAccount } from '@/types'
import { PAYMENT_METHOD, SETTLEMENT_DIRECTION } from '@/utils/dict'
import { useFinanceSubmit } from '@/utils/financeSubmit'
import SettlementBills from './SettlementBills.vue'

const props = defineProps<{ account: VendorAccount }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const message = useMessage()
type Choice = { bill: SettlementBill; value: number | null }
const purchases = ref<Choice[]>([])
const sales = ref<Choice[]>([])
const revision = ref(0)
const customerId = ref(props.account.linked_customer_id ?? null)
const direction = ref<TransferDirection>('none')
const transfer = ref<number | null>(null)
const methods = (['wechat', 'cash', 'alipay', 'other'] as const).map(value => ({ value, label: PAYMENT_METHOD[value] }))
const method = ref<NonNullable<SettlementRequest['method']>>('wechat')
const paidAt = ref<number | null>(null)
const remark = ref('')
const preview = ref<SettlementPreview>()
const confirming = ref(false)
const saving = ref(false)
const error = ref('')
const busy = ref(false)
const sum = (rows: Choice[]) => rows.reduce((s, x) => s + Math.round((x.value || 0) * 100), 0) / 100
const left = computed(() => sum(purchases.value))
const right = computed(() => sum(sales.value))
const diff = computed(() => Number((left.value - right.value).toFixed(2)))
const selected = (rows: Choice[]) => rows.map(x => ({ id: x.bill.id, amount: (x.value || 0).toFixed(2) }))
const payload = computed<SettlementRequest>(() => ({
  vendor_id: props.account.vendor_id, customer_id: customerId.value,
  purchases: selected(purchases.value), sales: selected(sales.value),
  direction: direction.value, transfer: direction.value === 'none' ? '0.00' : (transfer.value || 0).toFixed(2),
  method: direction.value === 'none' ? undefined : method.value,
  paid_at: direction.value !== 'none' && paidAt.value ? new Date(paidAt.value).toISOString() : undefined,
  remark: remark.value.trim() || undefined,
}))
const summary = computed(() => {
  const p = preview.value
  if (!p) return ''
  const remaining = (side: string) => p.lines.filter(l => l.side === side).reduce((s, l) => s + Number(l.after), 0).toFixed(2)
  return `所选单据剩余应付 ¥${remaining('purchase')}，应收 ¥${remaining('sale')}。平后账户应付 ¥${p.vendor_payable_balance}` +
    (p.customer_ar_balance == null ? '' : `，应收 ¥${p.customer_ar_balance}`)
})
function close() {
  if (!saving.value) emit('close')
}
function reset() {
  confirming.value = false
  purchases.value = []
  sales.value = []
  transfer.value = paidAt.value = null
  remark.value = ''
  direction.value = 'none'
  revision.value++
}
function changeCustomer(id: number | null) {
  if ((left.value || right.value) && !window.confirm('切换客户会清空已选单据，继续吗？')) return
  reset()
  customerId.value = id
}
watch(payload, (body, _, cleanup) => {
  preview.value = undefined
  busy.value = false
  error.value = ''
  if (!body.sales.length && !body.purchases.length) return
  if ([...body.sales, ...body.purchases].some(x => !Number(x.amount))) {
    error.value = '请填写每张单的参与金额'
    return
  }
  if (direction.value !== 'none' && (!transfer.value || transfer.value > Math.abs(diff.value) ||
    (diff.value > 0) !== (direction.value === 'pay'))) {
    error.value = '请按差额方向填写实际金额，不能超过差额'
    return
  }
  if (direction.value === 'none' && (!left.value || !right.value)) {
    error.value = '单边平账请选择转账方向并填写金额'
    return
  }
  busy.value = true
  let stale = false
  const timer = setTimeout(async () => {
    try {
      const result = await vendorApi.preview(body)
      if (!stale) preview.value = result
    } catch {
      if (!stale) error.value = '预览失败，请核对选单、余额及金额'
    } finally {
      if (!stale) busy.value = false
    }
  }, 250)
  cleanup(() => { stale = true; clearTimeout(timer) })
})
const send = useFinanceSubmit(async () => { reset() })
async function submit() {
  if (!preview.value || saving.value) return
  saving.value = true
  const body = { ...payload.value, snapshot: preview.value.snapshot }
  try {
    const result = await send(body, key => vendorApi.createOffset(body, key))
    if (result) {
      message.success(`平账成功 #${result.offset.id}`)
      emit('saved')
    }
  } finally { saving.value = false }
}
</script>

<style scoped>
.work { height: min(850px,90vh); display:grid; grid-template-rows:auto minmax(240px,1fr) auto; gap:14px; overflow:auto }
header,.bar { display:flex; align-items:center; gap:12px; flex-wrap:wrap }
header strong { font-size:18px; margin-right:auto }
.sides { display:grid; grid-template-columns:1fr 1fr; gap:16px; min-height:0; min-width:890px }
footer { padding:14px 18px; background:#f8fafc; border-radius:10px; font-variant-numeric:tabular-nums }
.summary { gap:28px; font-size:16px }
.bar + .bar { margin-top:12px }
.summary strong,.error { color:#b91c1c }
small { color:#64748b }
</style>
