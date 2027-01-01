<template>
  <n-drawer
    :show="show"
    placement="right"
    width="min(820px, 94vw)"
    @update:show="emit('update:show', $event)"
  >
    <n-drawer-content
      :title="title"
      closable
      :body-content-style="{ display: 'flex', flexDirection: 'column', height: '100%', padding: '14px 20px' }"
      :footer-style="{ padding: '12px 20px' }"
    >
      <div class="slip-controls">
        <div class="control-row">
          <div class="range-pills">
            <button
              v-for="opt in RANGES"
              :key="String(opt.value)"
              type="button"
              class="pill"
              :class="{ on: overdueOnly === opt.value }"
              @click="selectRange(opt.value)"
            >
              {{ opt.label }}（{{ opt.value ? overdueCount : allCount }}）
            </button>
          </div>
          <div class="control-actions">
            <n-checkbox
              v-if="hasQrCode && canCollect"
              :checked="showQrCode"
              @update:checked="onQrCodeToggle"
            >
              附带收款码
            </n-checkbox>
            <n-button size="small" :loading="fetching" @click="refresh">刷新</n-button>
          </div>
        </div>
        <n-input
          v-model:value="remark"
          size="small"
          clearable
          placeholder="选填：底部备注，如麻烦核对后微信转账"
        />
      </div>

      <div class="slip-preview">
        <n-spin :show="spinning" class="preview-spin">
          <div v-if="errorMsg" class="slip-error">
            <n-alert type="error" :bordered="false" title="收款单加载失败">{{ errorMsg }}</n-alert>
            <n-button size="small" :loading="fetching" @click="refresh">重试</n-button>
          </div>
          <div v-else-if="previewUrl" class="preview-frame">
            <img :src="previewUrl" alt="客户欠款收款单" class="slip-img" />
          </div>
          <div v-else class="preview-empty">暂无预览</div>
        </n-spin>
      </div>

      <template #footer>
        <div class="slip-footer">
          <span class="footer-hint">{{ canCollect ? '复制后可直接粘贴到微信发给客户' : '无需催款，仅供核对明细' }}</span>
          <n-space :size="8">
            <n-button :disabled="!canOperate" @click="downloadSlip">下载图片</n-button>
            <n-button
              type="primary"
              :loading="copying"
              :disabled="!canOperate"
              @click="copySlip"
            >
              复制图片
            </n-button>
          </n-space>
        </div>
      </template>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'
import { financeApi } from '@/api'
import type { BillsResponse } from '@/types'
import {
  copyCanvasImage,
  downloadCanvasImage,
  drawPaymentSlipCanvasAsync,
  slipAmount,
  type PaymentSlipOptions,
} from '@/utils/paymentSlipImage'
import {
  getCachedShopInfo,
  loadSalesNoteTemplate,
  type ImageElement,
  type SalesNoteTemplate,
} from '@/utils/salesNoteTemplate'

const props = defineProps<{
  show: boolean
  customerId: number | null
  customerName?: string
}>()
const emit = defineEmits<{ 'update:show': [boolean] }>()

const message = useMessage()

const RANGES: { label: string; value: boolean }[] = [
  { label: '全部未结清', value: false },
  { label: '仅逾期账单', value: true },
]

const billsData = ref<BillsResponse | null>(null)
const fetching = ref(false)
const rendering = ref(false)
const copying = ref(false)
const errorMsg = ref('')
const previewUrl = ref('')
const overdueOnly = ref(false)
const showQrCode = ref(true)
const remark = ref('')
const hasQrCode = ref(false)
const qrCodeSrc = ref('')
const qrCodeCaption = ref('扫码付款')
const shopName = ref('')
const shopPhone = ref('')

let latestCanvas: HTMLCanvasElement | null = null
let renderSeq = 0
let dataSeq = 0
let remarkTimer: ReturnType<typeof setTimeout> | null = null

const canCollect = computed(() => billsData.value && slipAmount(billsData.value, overdueOnly.value) > 0)
const title = computed(
  () => `${props.customerName || billsData.value?.summary.name || '客户'} · ${canCollect.value ? '收款单' : '账单明细'}`,
)
const allCount = computed(() => billsData.value?.bills.length || 0)
const overdueCount = computed(
  () => billsData.value?.bills.filter((b) => Number(b.overdue_days || 0) > 0).length || 0,
)
const spinning = computed(() => fetching.value || (rendering.value && !previewUrl.value))
const canOperate = computed(() => Boolean(canCollect.value && previewUrl.value) && !fetching.value && !rendering.value)

function clearRemarkTimer() {
  if (remarkTimer) {
    clearTimeout(remarkTimer)
    remarkTimer = null
  }
}

function resetState() {
  clearRemarkTimer()
  billsData.value = null
  errorMsg.value = ''
  previewUrl.value = ''
  latestCanvas = null
  overdueOnly.value = false
  showQrCode.value = true
  remark.value = ''
  hasQrCode.value = false
  qrCodeSrc.value = ''
  qrCodeCaption.value = '扫码付款'
  shopName.value = ''
  shopPhone.value = ''
}

function applyTemplate(tpl: SalesNoteTemplate) {
  const shop = getCachedShopInfo()
  shopName.value = shop.name?.trim() || ''
  shopPhone.value = shop.phone?.trim() || ''
  const imgEl = tpl.elements.find(
    (e): e is ImageElement => e.type === 'image' && e.visible && Boolean(e.src),
  )
  hasQrCode.value = Boolean(imgEl)
  if (imgEl) {
    qrCodeSrc.value = imgEl.src
    qrCodeCaption.value = imgEl.caption || '扫码付款'
  } else {
    qrCodeSrc.value = ''
  }
}

async function render() {
  const data = billsData.value
  if (!data) return
  const seq = ++renderSeq
  rendering.value = true
  try {
    const options: PaymentSlipOptions = {
      shopName: shopName.value || undefined,
      shopPhone: shopPhone.value || undefined,
      qrCodeSrc: hasQrCode.value ? qrCodeSrc.value : undefined,
      qrCodeCaption: qrCodeCaption.value,
      showQrCode: hasQrCode.value && showQrCode.value,
      overdueOnly: overdueOnly.value,
      remark: remark.value.trim() || undefined,
    }
    const canvas = await drawPaymentSlipCanvasAsync(data, options)
    if (seq !== renderSeq) return
    latestCanvas = canvas
    previewUrl.value = canvas.toDataURL('image/png')
    errorMsg.value = ''
  } catch {
    if (seq !== renderSeq) return
    latestCanvas = null
    previewUrl.value = ''
    errorMsg.value = '收款单图片生成失败，请重试'
  } finally {
    if (seq === renderSeq) rendering.value = false
  }
}

async function loadData(id: number, forceTemplate: boolean) {
  const seq = ++dataSeq
  clearRemarkTimer()
  fetching.value = true
  errorMsg.value = ''
  try {
    const [bills, tpl] = await Promise.all([
      financeApi.customerBills(id),
      loadSalesNoteTemplate(forceTemplate),
    ])
    if (seq !== dataSeq) return
    billsData.value = bills
    applyTemplate(tpl)
    fetching.value = false
    await render()
  } catch {
    if (seq !== dataSeq) return
    latestCanvas = null
    previewUrl.value = ''
    errorMsg.value = '账单加载失败，请检查网络后重试'
  } finally {
    if (seq === dataSeq) fetching.value = false
  }
}

function refresh() {
  if (!props.customerId) return
  loadData(props.customerId, true)
}

function selectRange(val: boolean) {
  if (overdueOnly.value === val) return
  overdueOnly.value = val
  render()
}

function onQrCodeToggle(val: boolean) {
  showQrCode.value = val
  render()
}

function copySlip() {
  if (!canOperate.value || !latestCanvas) return
  copying.value = true
  copyCanvasImage(latestCanvas)
    .then((copied) => {
      if (copied) {
        message.success('收款单图片已复制，可直接粘贴到微信发送')
      } else {
        message.warning('当前环境不能直接复制图片，请点击「下载图片」保存后发送')
      }
    })
    .finally(() => {
      copying.value = false
    })
}

function downloadSlip() {
  if (!canOperate.value || !latestCanvas) return
  const rawName = props.customerName || billsData.value?.summary.name || '客户'
  const safeName = rawName.replace(/[\\/:*?"<>|\r\n]/g, '').trim() || '客户'
  const d = new Date()
  const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  downloadCanvasImage(latestCanvas, `收款单-${safeName}-${dateStr}.png`)
  message.success('收款单图片已保存')
}

watch(remark, () => {
  clearRemarkTimer()
  if (!props.show || !billsData.value) return
  remarkTimer = setTimeout(() => {
    remarkTimer = null
    render()
  }, 250)
})

watch(
  () => [props.show, props.customerId] as const,
  ([show, id]) => {
    if (show && id) {
      dataSeq += 1
      renderSeq += 1
      resetState()
      loadData(id, false)
    } else if (!show) {
      dataSeq += 1
      renderSeq += 1
      clearRemarkTimer()
    }
  },
)

onBeforeUnmount(clearRemarkTimer)
</script>

<style scoped>
.slip-controls {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}
.control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.range-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.control-actions {
  display: flex;
  align-items: center;
  gap: 10px;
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

.slip-preview {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-subtle);
}
.preview-spin {
  width: 100%;
}
.preview-spin :deep(.n-spin-content) {
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.preview-frame {
  width: 100%;
  display: flex;
  justify-content: center;
}
.slip-img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 10px;
  background: #ffffff;
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14);
}
.preview-empty {
  padding: 48px 0;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
}
.slip-error {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 24px 0;
}

.slip-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.footer-hint {
  font-size: 12px;
  color: var(--text-3);
}
</style>
