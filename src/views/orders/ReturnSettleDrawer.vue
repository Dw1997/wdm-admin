<template>
  <n-drawer :show="show" width="min(1160px, 95vw)" @update:show="onShowChange">
    <n-drawer-content
      :title="`${customerName || '客户'} · 退货平单`"
      closable
      :body-content-style="{ display: 'flex', flexDirection: 'column', height: '100%', padding: '14px 20px', overflowY: 'auto' }"
    >
      <div class="top-bar">
        <div class="mode-pills">
          <button
            type="button"
            class="pill"
            :class="{ on: mode === 'offset' }"
            @click="mode = 'offset'"
          >
            抵扣其他未付订单
          </button>
          <button
            type="button"
            class="pill"
            :class="{ on: mode === 'refund' }"
            @click="mode = 'refund'"
          >
            挂账转线下退款
          </button>
        </div>
        <div class="summary-chips">
          <span class="chip">可抵挂账合计 <b>{{ formatMoney(totalAvailableCredit) }}</b></span>
          <span class="chip">待核销订单合计 <b>{{ formatMoney(totalUnpaidOrders) }}</b></span>
          <n-button size="small" :loading="loading" @click="reloadAll">刷新</n-button>
        </div>
      </div>

      <n-spin :show="loading">
        <!-- 模式一：抵扣其他未付订单 -->
        <template v-if="mode === 'offset'">
          <n-alert type="info" :bordered="false" style="margin-bottom: 12px">
            平单仅核销目标订单未付金额，不重复扣减客户总应收；原订单未付已在退货确认时冲减，不可再平回。提交后不可撤销。
          </n-alert>

          <div class="two-cols">
            <!-- 左栏：可抵扣退货单 -->
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">可抵扣退货单（{{ creditReturns.length }}）</span>
                <span class="panel-sub">点击选中后在右侧选择要抵扣的订单</span>
              </div>
              <div class="panel-table-wrap">
                <n-table size="small" :single-line="false">
                  <thead>
                    <tr>
                      <th>退货单号 / 原单</th>
                      <th class="num-col">当前可抵</th>
                      <th class="num-col">待分配</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="r in creditReturns"
                      :key="r.id"
                      class="clickable-row"
                      :class="{ selected: selectedReturnId === r.id }"
                      @click="selectedReturnId = r.id"
                    >
                      <td>
                        <div class="primary-text">{{ r.return_no }}</div>
                        <div class="sub-text">原单 {{ r.order_no }}</div>
                      </td>
                      <td class="num-col">{{ formatMoney(r.available_credit_amount) }}</td>
                      <td class="num-col">
                        <span :class="remainingReturnCents(r) > 0 ? 'amt-green' : 'muted'">
                          {{ formatMoney(remainingReturnCents(r) / 100) }}
                        </span>
                      </td>
                    </tr>
                    <tr v-if="!creditReturns.length">
                      <td colspan="3" class="empty-cell">该客户暂无可抵扣的挂账退货单</td>
                    </tr>
                  </tbody>
                </n-table>
              </div>
            </div>

            <!-- 右栏：待核销订单 -->
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">待核销订单（{{ unpaidOrders.length }}）</span>
                <span class="panel-sub">已送达且未结清，按送达日由早到晚排序</span>
              </div>
              <div class="panel-table-wrap">
                <n-table size="small" :single-line="false">
                  <thead>
                    <tr>
                      <th>订单号 / 送达日</th>
                      <th class="num-col">实送</th>
                      <th class="num-col">已收/抹零/平入/互抵</th>
                      <th class="num-col">剩余待核销</th>
                      <th style="width: 96px">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="o in unpaidOrders" :key="o.id">
                      <td>
                        <div class="primary-text">{{ o.order_no }}</div>
                        <div class="sub-text">{{ o.delivered_at ? formatDate(o.delivered_at, 'YYYY-MM-DD') : formatDate(o.created_at, 'YYYY-MM-DD') }}</div>
                      </td>
                      <td class="num-col">{{ formatMoney(o.delivered_amount ?? o.total_amount) }}</td>
                      <td class="num-col sub-text">
                        {{ formatMoney(o.paid_amount) }} / {{ formatMoney(o.discount_amount) }} / {{ formatMoney(o.return_settled_amount ?? 0) }} / {{ formatMoney(Number(o.vendor_offset_amount || 0)) }}
                      </td>
                      <td class="num-col">
                        <span class="amt-red">{{ formatMoney(remainingOrderCents(o) / 100) }}</span>
                      </td>
                      <td>
                        <span v-if="isOriginalOrderOfSelected(o.id)" class="muted sub-text">原单不可平回</span>
                        <span v-else-if="hasPair(selectedReturnId, o.id)" class="muted sub-text">已加入</span>
                        <n-button
                          v-else
                          size="tiny"
                          type="primary"
                          secondary
                          :disabled="!canAddOrder(o)"
                          @click="addAllocation(o)"
                        >
                          加入平单
                        </n-button>
                      </td>
                    </tr>
                    <tr v-if="!unpaidOrders.length">
                      <td colspan="5" class="empty-cell">该客户暂无待核销的已送达订单（可切换“挂账转线下退款”）</td>
                    </tr>
                  </tbody>
                </n-table>
              </div>
            </div>
          </div>

          <!-- 中间：本次抵扣明细 -->
          <div class="alloc-card">
            <div class="panel-head">
              <span class="panel-title">本次抵扣明细（{{ allocations.length }}）</span>
              <span class="panel-sub">支持一退多单 / 多退一单；金额须大于 0 且不超过双方剩余额度</span>
            </div>
            <n-table size="small" :single-line="false">
              <thead>
                <tr>
                  <th>退货单号</th>
                  <th>目标订单号</th>
                  <th style="width: 180px">本次抵扣金额（元）</th>
                  <th style="width: 72px">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, idx) in allocations" :key="`${line.return_order_id}-${line.order_id}`">
                  <td>{{ line.return_no }}</td>
                  <td>{{ line.order_no }}</td>
                  <td>
                    <n-input-number
                      v-model:value="line.amount"
                      size="small"
                      :min="0.01"
                      :max="maxEditableAmount(line)"
                      :precision="2"
                      :show-button="false"
                      style="width: 150px"
                    />
                  </td>
                  <td>
                    <n-button text type="error" size="small" @click="allocations.splice(idx, 1)">删除</n-button>
                  </td>
                </tr>
                <tr v-if="!allocations.length">
                  <td colspan="4" class="empty-cell">请在上方左侧选中退货单，并在右侧点击「加入平单」</td>
                </tr>
              </tbody>
            </n-table>
            <div class="alloc-foot">
              <span class="alloc-total">本组合计：<b>{{ formatMoney(allocationTotalCents / 100) }}</b></span>
              <n-space>
                <n-button size="small" :disabled="!allocations.length || submitting" @click="allocations = []">清空明细</n-button>
                <n-button
                  size="small"
                  type="primary"
                  :loading="submitting"
                  :disabled="!allocations.length || allocationTotalCents <= 0"
                  @click="confirmSubmitSettle"
                >
                  提交平单
                </n-button>
              </n-space>
            </div>
          </div>

          <!-- 下方：历史平单记录 -->
          <div class="history-card">
            <div class="panel-head">
              <span class="panel-title">历史平单记录（{{ historyTotal }}）</span>
            </div>
            <n-table size="small" :single-line="false">
              <thead>
                <tr>
                  <th style="width: 168px">平单时间</th>
                  <th class="num-col" style="width: 110px">合计金额</th>
                  <th>抵扣明细</th>
                  <th style="width: 90px">操作人</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in historyList" :key="item.id">
                  <td>{{ formatDateTime(item.created_at) }}</td>
                  <td class="num-col">{{ formatMoney(item.total_amount) }}</td>
                  <td>
                    <div v-for="a in item.allocations" :key="`${a.return_order_id}-${a.order_id}`" class="sub-text">
                      {{ a.return_no }} → {{ a.order_no }}：{{ formatMoney(a.amount) }}
                    </div>
                  </td>
                  <td>{{ item.created_by_name || '—' }}</td>
                </tr>
                <tr v-if="!historyList.length">
                  <td colspan="4" class="empty-cell">暂无历史平单记录</td>
                </tr>
              </tbody>
            </n-table>
          </div>
        </template>

        <!-- 模式二：挂账转线下退款 -->
        <template v-else>
          <n-alert type="warning" :bordered="false" style="margin-bottom: 14px">
            适用于客户要求把挂账余额直接退钱的场景。提交后将扣减退货单可抵扣余额、生成实退记录并回正客户往来余额，提交后不可撤销。
          </n-alert>

          <div v-if="!creditReturns.length" class="empty-block">
            <n-empty description="该客户暂无可转线下退款的挂账退货单" />
          </div>

          <n-card v-else size="small" :bordered="true">
            <n-form label-placement="left" label-width="110" :disabled="submitting">
              <n-form-item label="退货单" required>
                <n-select
                  v-model:value="refundReturnId"
                  :options="refundReturnOptions"
                  placeholder="请选择有挂账余额的退货单"
                  style="max-width: 460px"
                />
              </n-form-item>
              <n-form-item v-if="activeRefundReturn" label="原订单 / 余额">
                <span class="sub-text">
                  原单 {{ activeRefundReturn.order_no }} · 挂账 {{ formatMoney(activeRefundReturn.credit_amount) }} · 已平 {{ formatMoney(activeRefundReturn.settled_amount) }} ·
                  <b class="amt-green">当前可退 {{ formatMoney(activeRefundReturn.available_credit_amount) }}</b>
                </span>
              </n-form-item>
              <n-form-item label="线下退款方式" required>
                <n-radio-group v-model:value="refundMethod">
                  <n-space>
                    <n-radio value="wechat">微信</n-radio>
                    <n-radio value="alipay">支付宝</n-radio>
                    <n-radio value="cash">现金</n-radio>
                  </n-space>
                </n-radio-group>
              </n-form-item>
              <n-form-item label="退款金额（元）" required>
                <n-space align="center">
                  <n-input-number
                    v-model:value="refundAmount"
                    :min="0.01"
                    :max="activeRefundMax"
                    :precision="2"
                    :show-button="false"
                    style="width: 180px"
                  />
                  <n-button
                    v-if="activeRefundReturn"
                    size="tiny"
                    text
                    type="primary"
                    @click="refundAmount = activeRefundMax"
                  >
                    全部退清（{{ formatMoney(activeRefundMax) }}）
                  </n-button>
                </n-space>
              </n-form-item>
              <n-form-item label="备注">
                <n-input
                  v-model:value="refundRemark"
                  type="textarea"
                  :rows="2"
                  :maxlength="200"
                  placeholder="选填，如：微信转账退回客户"
                  style="max-width: 460px"
                />
              </n-form-item>
              <n-form-item label=" ">
                <n-button
                  type="primary"
                  :loading="submitting"
                  :disabled="!activeRefundReturn || !refundAmount || refundAmount <= 0 || refundAmount > activeRefundMax"
                  @click="confirmSubmitRefund"
                >
                  确认转线下退款
                </n-button>
              </n-form-item>
            </n-form>
          </n-card>
        </template>
      </n-spin>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDialog, useMessage } from 'naive-ui'
import { fetchAllPages, orderApi, returnApi } from '@/api'
import { confirmAction } from '@/utils/confirm'
import { formatDate, formatMoney } from '@/utils/format'
import { useWarningNotifier } from '@/utils/warnings'
import type {
  OfflineRefundMethod,
  OrderListItem,
  ReturnOrder,
  ReturnSettlement,
} from '@/types'

interface DraftAllocation {
  return_order_id: number
  return_no: string
  order_id: number
  order_no: string
  amount: number
}

const props = defineProps<{
  show: boolean
  customerId: number | null
  customerName: string
  initialReturnId?: number | null
  initialMode?: 'offset' | 'refund'
}>()

const emit = defineEmits<{
  'update:show': [boolean]
  settled: []
}>()

const message = useMessage()
const dialog = useDialog()
const notifyWarnings = useWarningNotifier()

const mode = ref<'offset' | 'refund'>('offset')
const loading = ref(false)
const submitting = ref(false)

const creditReturns = ref<ReturnOrder[]>([])
const unpaidOrders = ref<OrderListItem[]>([])
const historyList = ref<ReturnSettlement[]>([])
const historyTotal = ref(0)

const selectedReturnId = ref<number | null>(null)
const allocations = ref<DraftAllocation[]>([])

const refundReturnId = ref<number | null>(null)
const refundMethod = ref<OfflineRefundMethod>('wechat')
const refundAmount = ref<number | null>(null)
const refundRemark = ref('')

let loadSeq = 0
let pendingSettleKey: { body: string; key: string } | undefined
let pendingRefundKey: { body: string; key: string } | undefined

const toCents = (v: string | number | null | undefined) => Math.round(Number(v || 0) * 100)
const formatDecimal = (v: number) => v.toFixed(2)
const formatDateTime = (v: string) =>
  new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })

const totalAvailableCredit = computed(() =>
  creditReturns.value.reduce((sum, r) => sum + toCents(r.available_credit_amount), 0) / 100,
)
const totalUnpaidOrders = computed(() =>
  unpaidOrders.value.reduce((sum, o) => sum + toCents(o.unpaid_amount), 0) / 100,
)

const selectedReturn = computed(() =>
  creditReturns.value.find((r) => r.id === selectedReturnId.value) ?? null,
)

const activeRefundReturn = computed(() =>
  creditReturns.value.find((r) => r.id === refundReturnId.value) ?? null,
)
const activeRefundMax = computed(() =>
  activeRefundReturn.value ? Number(activeRefundReturn.value.available_credit_amount) : 0,
)
const refundReturnOptions = computed(() =>
  creditReturns.value.map((r) => ({
    value: r.id,
    label: `${r.return_no}（原单 ${r.order_no} · 可退 ${formatMoney(r.available_credit_amount)}）`,
  })),
)

function allocatedByReturnCents(returnId: number, excludeOrderId?: number): number {
  return allocations.value
    .filter((a) => a.return_order_id === returnId && (excludeOrderId == null || a.order_id !== excludeOrderId))
    .reduce((sum, a) => sum + toCents(a.amount), 0)
}

function allocatedByOrderCents(orderId: number, excludeReturnId?: number): number {
  return allocations.value
    .filter((a) => a.order_id === orderId && (excludeReturnId == null || a.return_order_id !== excludeReturnId))
    .reduce((sum, a) => sum + toCents(a.amount), 0)
}

function remainingReturnCents(r: ReturnOrder): number {
  return Math.max(0, toCents(r.available_credit_amount) - allocatedByReturnCents(r.id))
}

function remainingOrderCents(o: OrderListItem): number {
  return Math.max(0, toCents(o.unpaid_amount) - allocatedByOrderCents(o.id))
}

const allocationTotalCents = computed(() =>
  allocations.value.reduce((sum, a) => sum + toCents(a.amount), 0),
)

function isOriginalOrderOfSelected(orderId: number): boolean {
  return Boolean(selectedReturn.value && selectedReturn.value.order_id === orderId)
}

function hasPair(returnId: number | null, orderId: number): boolean {
  if (!returnId) return false
  return allocations.value.some((a) => a.return_order_id === returnId && a.order_id === orderId)
}

function canAddOrder(o: OrderListItem): boolean {
  const ret = selectedReturn.value
  if (!ret) return false
  if (ret.order_id === o.id) return false
  if (hasPair(ret.id, o.id)) return false
  return remainingReturnCents(ret) > 0 && remainingOrderCents(o) > 0
}

function addAllocation(o: OrderListItem) {
  const ret = selectedReturn.value
  if (!ret || !canAddOrder(o)) return
  const cents = Math.min(remainingReturnCents(ret), remainingOrderCents(o))
  if (cents <= 0) return
  allocations.value.push({
    return_order_id: ret.id,
    return_no: ret.return_no,
    order_id: o.id,
    order_no: o.order_no,
    amount: cents / 100,
  })
}

function maxEditableAmount(line: DraftAllocation): number {
  const ret = creditReturns.value.find((r) => r.id === line.return_order_id)
  const ord = unpaidOrders.value.find((o) => o.id === line.order_id)
  if (!ret || !ord) return line.amount
  const maxRet = Math.max(0, toCents(ret.available_credit_amount) - allocatedByReturnCents(ret.id, line.order_id))
  const maxOrd = Math.max(0, toCents(ord.unpaid_amount) - allocatedByOrderCents(ord.id, line.return_order_id))
  return Math.min(maxRet, maxOrd) / 100
}

function onShowChange(val: boolean) {
  if (submitting.value && !val) return
  emit('update:show', val)
}

async function reloadAll() {
  if (!props.customerId) return
  const seq = ++loadSeq
  loading.value = true
  try {
    const [returns, orders, history] = await Promise.all([
      fetchAllPages((page) =>
        returnApi.list({
          customer_id: props.customerId!,
          available_credit_only: true,
          page,
          page_size: 50,
        }),
      ),
      fetchAllPages((page) =>
        orderApi.list({
          customer_id: props.customerId!,
          status: 'delivered',
          unpaid_only: true,
          page,
          page_size: 50,
        }),
      ),
      returnApi.settlements({ customer_id: props.customerId!, page: 1, page_size: 20 }),
    ])
    if (seq !== loadSeq) return
    creditReturns.value = returns
    // 按送达日由早到晚排，方便优先核销最早欠款单
    unpaidOrders.value = [...orders].sort((a, b) =>
      String(a.delivered_at || a.created_at).localeCompare(String(b.delivered_at || b.created_at)),
    )
    historyList.value = history.items
    historyTotal.value = history.total
    allocations.value = []

    const preferredId = props.initialReturnId
    const hasPreferred = preferredId != null && returns.some((r) => r.id === preferredId)
    if (!returns.some((r) => r.id === selectedReturnId.value)) {
      selectedReturnId.value = hasPreferred ? preferredId! : (returns[0]?.id ?? null)
    }
    if (!returns.some((r) => r.id === refundReturnId.value)) {
      refundReturnId.value = hasPreferred ? preferredId! : (returns[0]?.id ?? null)
    }
    syncDefaultRefundAmount()
  } catch {
    // 统一拦截器提示
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function syncDefaultRefundAmount() {
  const ret = activeRefundReturn.value
  refundAmount.value = ret ? Number(ret.available_credit_amount) : null
}

watch(refundReturnId, () => {
  syncDefaultRefundAmount()
})

watch(
  () => [props.show, props.customerId, props.initialReturnId, props.initialMode],
  ([show, customerId]) => {
    if (!show || !customerId) return
    mode.value = props.initialMode ?? 'offset'
    selectedReturnId.value = props.initialReturnId ?? null
    refundReturnId.value = props.initialReturnId ?? null
    refundMethod.value = 'wechat'
    refundRemark.value = ''
    pendingSettleKey = undefined
    pendingRefundKey = undefined
    void reloadAll()
  },
)

function confirmSubmitSettle() {
  if (!props.customerId || !allocations.value.length || submitting.value) return
  for (const line of allocations.value) {
    if (!line.amount || line.amount <= 0) {
      message.warning(`请填写 ${line.return_no} → ${line.order_no} 的有效金额`)
      return
    }
    if (toCents(line.amount) > toCents(maxEditableAmount(line))) {
      message.warning(`${line.return_no} → ${line.order_no} 金额超出可抵/待核销上限`)
      return
    }
  }
  const totalText = formatMoney(allocationTotalCents.value / 100)
  confirmAction(dialog, {
    title: '确认提交平单',
    content: `本次将抵扣 ${allocations.value.length} 笔，合计 ${totalText}。平单仅核销目标订单未付金额，不重复扣减客户总应收，提交后不可撤销。确认提交？`,
    confirmText: '确认提交',
    cancelText: '取消',
    onConfirm: submitSettle,
  })
}

async function submitSettle() {
  if (!props.customerId || !allocations.value.length || submitting.value) return
  submitting.value = true
  try {
    const payload = {
      customer_id: props.customerId,
      allocations: allocations.value.map((a) => ({
        return_order_id: a.return_order_id,
        order_id: a.order_id,
        amount: formatDecimal(a.amount),
      })),
    }
    const serialized = JSON.stringify(payload)
    if (pendingSettleKey?.body !== serialized) {
      pendingSettleKey = { body: serialized, key: crypto.randomUUID() }
    }
    const result = await returnApi.settle(payload, pendingSettleKey.key)
    pendingSettleKey = undefined
    notifyWarnings(result.warnings)
    message.success(`平单成功，合计抵扣 ${formatMoney(result.return_settlement.total_amount)}`)
    emit('settled')
    await reloadAll()
  } catch (err: any) {
    const code = err?.response?.data?.code
    if (code === 'settlement_amount_exceeded') {
      pendingSettleKey = undefined
      message.warning('余额已发生变动，已为您刷新最新可抵金额，请重新确认')
      await reloadAll()
    }
  } finally {
    submitting.value = false
  }
}

function confirmSubmitRefund() {
  const ret = activeRefundReturn.value
  if (!ret || !refundAmount.value || refundAmount.value <= 0 || submitting.value) return
  if (toCents(refundAmount.value) > toCents(ret.available_credit_amount)) {
    message.warning('退款金额不能超过当前可退挂账余额')
    return
  }
  const methodLabel = refundMethod.value === 'wechat' ? '微信' : refundMethod.value === 'alipay' ? '支付宝' : '现金'
  confirmAction(dialog, {
    title: '确认挂账转线下退款',
    content: `确认将退货单 ${ret.return_no} 的挂账余额通过【${methodLabel}】退还 ${formatMoney(refundAmount.value)} 给客户？提交后将扣减可抵余额并记入实退流水，不可撤销。`,
    confirmText: '确认退款',
    cancelText: '取消',
    danger: true,
    onConfirm: submitRefund,
  })
}

async function submitRefund() {
  const ret = activeRefundReturn.value
  if (!ret || !refundAmount.value || submitting.value) return
  submitting.value = true
  try {
    const payload = {
      refund_method: refundMethod.value,
      amount: formatDecimal(refundAmount.value),
      remark: refundRemark.value.trim() || null,
    }
    const serialized = JSON.stringify({ id: ret.id, payload })
    if (pendingRefundKey?.body !== serialized) {
      pendingRefundKey = { body: serialized, key: crypto.randomUUID() }
    }
    const result = await returnApi.refundCredit(ret.id, payload, pendingRefundKey.key)
    pendingRefundKey = undefined
    notifyWarnings(result.warnings)
    message.success(`已转为线下退款 ${formatMoney(payload.amount)}`)
    refundRemark.value = ''
    emit('settled')
    await reloadAll()
  } catch (err: any) {
    const code = err?.response?.data?.code
    if (code === 'settlement_amount_exceeded') {
      pendingRefundKey = undefined
      message.warning('挂账余额已发生变动，已为您刷新最新余额')
      await reloadAll()
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}
.mode-pills {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pill {
  height: 28px;
  padding: 0 12px;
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
.summary-chips {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12.5px;
  color: var(--text-2);
}
.chip b {
  color: var(--text-1);
  font-variant-numeric: tabular-nums;
}
.two-cols {
  display: grid;
  grid-template-columns: minmax(300px, 1fr) minmax(420px, 1.45fr);
  gap: 12px;
  margin-bottom: 14px;
}
.panel,
.alloc-card,
.history-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-card);
  overflow: hidden;
}
.alloc-card,
.history-card {
  margin-bottom: 14px;
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border);
}
.panel-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}
.panel-sub {
  font-size: 11.5px;
  color: var(--text-3);
}
.panel-table-wrap {
  max-height: 260px;
  overflow-y: auto;
}
.clickable-row {
  cursor: pointer;
}
.clickable-row.selected td {
  background: var(--primary-soft) !important;
}
.primary-text {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-1);
}
.sub-text {
  font-size: 11.5px;
  color: var(--text-3);
}
.num-col {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.amt-green {
  color: var(--success);
  font-weight: 600;
}
.amt-red {
  color: var(--danger);
  font-weight: 600;
}
.muted {
  color: var(--text-3);
}
.empty-cell {
  text-align: center;
  color: var(--text-3);
  padding: 20px 12px !important;
}
.empty-block {
  padding: 40px 0;
}
.alloc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-top: 1px solid var(--border);
  background: var(--bg-subtle);
}
.alloc-total {
  font-size: 13px;
  color: var(--text-2);
}
.alloc-total b {
  color: var(--primary);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 900px) {
  .two-cols {
    grid-template-columns: 1fr;
  }
}
</style>
