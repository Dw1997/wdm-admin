<template>
  <div class="designer-root" tabindex="-1" @keydown="onKeydown">
    <!-- 顶部工具栏 -->
    <div class="designer-toolbar">
      <div class="toolbar-group">
        <n-select
          :value="draft.paper"
          :options="paperOptions"
          size="small"
          style="width: 175px"
          @update:value="onPaperChange"
        />
        <n-input-number
          v-model:value="draft.widthMm"
          :min="120"
          :max="320"
          :precision="0"
          size="small"
          :show-button="false"
          style="width: 68px"
          @update:value="draft.paper = 'custom'"
        />
        <span class="x-sep">×</span>
        <n-input-number
          v-model:value="draft.heightMm"
          :min="80"
          :max="420"
          :precision="0"
          size="small"
          :show-button="false"
          style="width: 68px"
          @update:value="draft.paper = 'custom'"
        />
        <span class="unit-label">mm</span>
      </div>

      <div class="toolbar-group">
        <n-button size="small" secondary @click="addTextLayer">+ 自由文本</n-button>
        <n-button size="small" secondary @click="triggerUploadNewImage">+ 图片 / 收款码</n-button>
        <input ref="newImgInputRef" type="file" accept="image/*" style="display: none" @change="onNewImageSelected" />
      </div>

      <div class="toolbar-group">
        <n-button size="tiny" quaternary @click="stepZoom(-0.1)">−</n-button>
        <span class="zoom-text">{{ Math.round(zoom * 100) }}%</span>
        <n-button size="tiny" quaternary @click="stepZoom(0.1)">+</n-button>
        <n-button size="tiny" quaternary @click="fitZoom">适应</n-button>
        <n-checkbox v-model:checked="snapGrid" size="small">网格吸附</n-checkbox>
      </div>

      <div class="toolbar-group toolbar-right">
        <n-button size="small" secondary type="primary" @click="copyPreview">复制预览图</n-button>
        <n-button size="small" @click="downloadPreview">下载</n-button>
        <n-button size="small" :disabled="saving" @click="resetDefault">恢复默认</n-button>
        <n-button size="small" type="primary" :loading="saving" @click="save">保存模板</n-button>
      </div>
    </div>

    <!-- 主体：左中央自由画布 + 右侧属性/图层面板 -->
    <div class="designer-body">
      <div ref="stageWrapRef" class="stage-wrap" @pointerdown.self="selectedId = null">
        <div
          class="canvas-paper"
          :class="{ 'show-grid': snapGrid }"
          :style="{
            width: `${metrics.width * zoom}px`,
            height: `${metrics.height * zoom}px`,
          }"
          @pointerdown.self="selectedId = null"
        >
          <img
            v-if="previewUrl"
            :src="previewUrl"
            alt="销售单实时画布"
            class="paper-img"
            draggable="false"
            @pointerdown.self="selectedId = null"
          />

          <!-- 可拖动/缩放的图层叠加层 -->
          <div
            v-for="el in visibleElements"
            :key="el.id"
            class="layer-box"
            :class="{ selected: selectedId === el.id, dragging: dragState?.id === el.id }"
            :style="layerBoxStyle(el)"
            @pointerdown.stop="startDrag(el, $event)"
          >
            <span class="layer-tag">{{ el.name }}</span>
            <template v-if="selectedId === el.id">
              <span class="coord-badge">{{ el.x }}, {{ el.y }} · {{ el.w }}×{{ el.h }}</span>
              <span
                v-for="dir in RESIZE_DIRS"
                :key="dir"
                class="resize-handle"
                :class="`handle-${dir}`"
                @pointerdown.stop="startResize(el, dir, $event)"
              />
            </template>
          </div>
        </div>
      </div>

      <!-- 右侧面板 -->
      <div class="inspector-panel">
        <n-tabs v-model:value="inspectorTab" type="line" size="small">
          <n-tab-pane name="props" tab="图层属性">
            <div v-if="!selectedEl" class="empty-inspector">
              <p>点击左侧画布上的任意模块（标题、页眉、商品表、底部文字、收款码等）即可直接<strong>拖动位置</strong>、<strong>拉边角缩放大小</strong>，并在此调整详细样式。</p>
              <p class="tip-sub">快捷键：方向键 1px 微调，Shift + 方向键 10px 微调，Delete 删除自定义图层。</p>
            </div>

            <div v-else class="prop-scroll">
              <div class="prop-head">
                <n-input v-model:value="selectedEl.name" size="tiny" style="flex: 1" />
                <n-switch v-model:value="selectedEl.visible" size="small" />
                <n-button
                  v-if="isDeletable(selectedEl)"
                  size="tiny"
                  text
                  type="error"
                  @click="removeElement(selectedEl.id)"
                >删除</n-button>
              </div>

              <!-- 位置与尺寸 -->
              <div class="prop-block">
                <div class="block-title">
                  <span>位置与尺寸 (px)</span>
                  <div class="quick-align">
                    <n-button size="tiny" quaternary @click="centerHorizontally(selectedEl)">居中</n-button>
                    <n-button size="tiny" quaternary @click="fillFullWidth(selectedEl)">铺满宽</n-button>
                  </div>
                </div>
                <div class="xywh-grid">
                  <label><span>X</span><n-input-number v-model:value="selectedEl.x" :min="0" :max="metrics.width" :precision="0" size="tiny" :show-button="false" /></label>
                  <label><span>Y</span><n-input-number v-model:value="selectedEl.y" :min="0" :max="metrics.height" :precision="0" size="tiny" :show-button="false" /></label>
                  <label><span>宽</span><n-input-number v-model:value="selectedEl.w" :min="24" :max="metrics.width" :precision="0" size="tiny" :show-button="false" /></label>
                  <label><span>高</span><n-input-number v-model:value="selectedEl.h" :min="20" :max="2000" :precision="0" size="tiny" :show-button="false" /></label>
                </div>
              </div>

              <!-- 单据标题属性 -->
              <template v-if="selectedEl.type === 'title'">
                <div class="prop-block">
                  <label class="p-field"><span>主标题</span><n-input v-model:value="selectedEl.text" size="small" /></label>
                  <label class="p-field"><span>副标题（选填）</span><n-input v-model:value="selectedEl.subtitle" size="small" placeholder="留空不显示" /></label>
                  <div class="two-col">
                    <label class="p-field"><span>字号</span><n-input-number v-model:value="selectedEl.fontSize" :min="14" :max="64" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>对齐</span><n-select v-model:value="selectedEl.align" :options="alignOptions" size="small" /></label>
                  </div>
                  <div class="inline-row">
                    <n-checkbox v-model:checked="selectedEl.bold">加粗</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.showPageNo">右上角显示页码 (1/1)</n-checkbox>
                  </div>
                </div>
              </template>

              <!-- 页眉信息属性 -->
              <template v-else-if="selectedEl.type === 'meta'">
                <div class="prop-block">
                  <div class="block-title">
                    <span>显示字段</span>
                    <n-button size="tiny" type="primary" secondary @click="splitMetaIntoLayers(selectedEl)">拆分为独立字段</n-button>
                  </div>
                  <div class="check-grid">
                    <n-checkbox v-model:checked="selectedEl.fields.customer">客户名称</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.phone">客户电话</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.date">下单日期</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.orderNo">单据编号</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.deliveryMode">送货方式</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.salesName">业务员</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.fields.deliveredAt">送达时间</n-checkbox>
                  </div>
                  <div class="three-col">
                    <label class="p-field">
                      <span>列对齐</span>
                      <n-select v-model:value="selectedEl.columns" :options="metaColumnOptions" size="small" />
                    </label>
                    <label class="p-field"><span>字号</span><n-input-number v-model:value="selectedEl.fontSize" :min="11" :max="32" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>行高</span><n-input-number v-model:value="selectedEl.lineHeight" :min="16" :max="48" :precision="0" size="small" :show-button="false" /></label>
                  </div>
                  <p class="tip-sub">点击「拆分为独立字段」后，每个字段会变成独立图层，可拖到画布任意位置。</p>
                </div>
              </template>

              <!-- 商品明细表属性 -->
              <template v-else-if="selectedEl.type === 'table'">
                <div class="prop-block">
                  <label class="p-field">
                    <span>表格边框风格</span>
                    <n-radio-group v-model:value="selectedEl.borderStyle" size="small">
                      <n-radio-button value="grid">全实线网格</n-radio-button>
                      <n-radio-button value="minimal">极简横线</n-radio-button>
                    </n-radio-group>
                  </label>
                  <div class="three-col">
                    <label class="p-field"><span>字号</span><n-input-number v-model:value="selectedEl.fontSize" :min="11" :max="28" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>行高</span><n-input-number v-model:value="selectedEl.rowHeight" :min="22" :max="60" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>最少行数</span><n-input-number v-model:value="selectedEl.minRows" :min="0" :max="25" :precision="0" size="small" :show-button="false" /></label>
                  </div>
                  <div class="two-col">
                    <label class="p-field"><span>总计文案</span><n-input v-model:value="selectedEl.totalLabel" size="small" /></label>
                    <div class="v-center">
                      <n-checkbox v-model:checked="selectedEl.showUpperTotal">显示中文大写</n-checkbox>
                    </div>
                  </div>
                </div>

                <div class="prop-block">
                  <div class="block-title">明细列（显隐 / 标题 / 宽度权重 / 对齐 / 顺序）</div>
                  <div class="col-list">
                    <div v-for="(col, idx) in selectedEl.columns" :key="col.key" class="col-item">
                      <n-checkbox v-model:checked="col.visible" />
                      <n-input v-model:value="col.label" size="tiny" />
                      <n-input-number v-model:value="col.widthWeight" :min="20" :max="500" :precision="0" size="tiny" :show-button="false" />
                      <n-select v-model:value="col.align" :options="alignShortOptions" size="tiny" />
                      <div class="mini-sort">
                        <n-button size="tiny" quaternary :disabled="idx === 0" @click="moveTableCol(selectedEl, idx, -1)">↑</n-button>
                        <n-button size="tiny" quaternary :disabled="idx === selectedEl.columns.length - 1" @click="moveTableCol(selectedEl, idx, 1)">↓</n-button>
                      </div>
                    </div>
                  </div>
                </div>
              </template>

              <!-- 结算明细属性 -->
              <template v-else-if="selectedEl.type === 'settlement'">
                <div class="prop-block">
                  <div class="two-col">
                    <label class="p-field"><span>字号</span><n-input-number v-model:value="selectedEl.fontSize" :min="11" :max="28" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>对齐</span><n-select v-model:value="selectedEl.align" :options="alignOptions" size="small" /></label>
                  </div>
                  <p class="tip-sub">自动展示订单/实送金额、优惠券抵扣、抹零、退货冲抵、已收金额与剩余应收。</p>
                </div>
              </template>

              <!-- 自由文本属性 -->
              <template v-else-if="selectedEl.type === 'text'">
                <div class="prop-block">
                  <label class="p-field">
                    <span>文本内容（支持多行）</span>
                    <n-input
                      v-model:value="selectedEl.content"
                      type="textarea"
                      :autosize="{ minRows: 3, maxRows: 7 }"
                      size="small"
                      placeholder="输入地址、电话、微信号、银行卡号或签收栏文案..."
                    />
                  </label>
                  <div class="var-chips">
                    <span class="var-label">插入变量：</span>
                    <n-button
                      v-for="v in DYNAMIC_VAR_HINTS"
                      :key="v.token"
                      size="tiny"
                      secondary
                      @click="appendVar(selectedEl, v.token)"
                    >{{ v.label }}</n-button>
                  </div>
                  <div class="three-col">
                    <label class="p-field"><span>字号</span><n-input-number v-model:value="selectedEl.fontSize" :min="10" :max="48" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>行高</span><n-input-number v-model:value="selectedEl.lineHeight" :min="14" :max="60" :precision="0" size="small" :show-button="false" /></label>
                    <label class="p-field"><span>对齐</span><n-select v-model:value="selectedEl.align" :options="alignShortOptions" size="small" /></label>
                  </div>
                  <div class="inline-row">
                    <n-checkbox v-model:checked="selectedEl.bold">加粗</n-checkbox>
                    <n-checkbox v-model:checked="selectedEl.hideIfEmptyVar">变量为空时自动隐藏</n-checkbox>
                  </div>
                </div>
              </template>

              <!-- 图片 / 收款码属性 -->
              <template v-else-if="selectedEl.type === 'image'">
                <div class="prop-block">
                  <div class="img-thumb-row">
                    <img v-if="selectedEl.src" :src="selectedEl.src" alt="预览" class="img-thumb" />
                    <div v-else class="img-thumb empty">未上传</div>
                    <n-button size="small" secondary @click="triggerReplaceImage">更换图片</n-button>
                    <input ref="replaceImgInputRef" type="file" accept="image/*" style="display: none" @change="onReplaceImageSelected" />
                  </div>
                  <label class="p-field"><span>图片下方说明（选填）</span><n-input v-model:value="selectedEl.caption" size="small" placeholder="例如：微信扫码付款" /></label>
                  <div class="two-col">
                    <label class="p-field"><span>说明字号</span><n-input-number v-model:value="selectedEl.captionSize" :min="10" :max="24" :precision="0" size="small" :show-button="false" /></label>
                    <div class="v-center">
                      <n-checkbox v-model:checked="selectedEl.keepAspect">保持图片比例</n-checkbox>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </n-tab-pane>

          <n-tab-pane name="layers" tab="全部图层">
            <div class="layer-list">
              <div
                v-for="(el, idx) in draft.elements"
                :key="el.id"
                class="layer-row"
                :class="{ active: selectedId === el.id }"
                @click="selectLayer(el.id)"
              >
                <n-checkbox v-model:checked="el.visible" @click.stop />
                <span class="layer-row-name">{{ el.name }}</span>
                <span class="layer-row-type">{{ typeLabel(el.type) }}</span>
                <div class="mini-sort" @click.stop>
                  <n-button size="tiny" quaternary :disabled="idx === 0" @click="moveLayer(idx, -1)">↑</n-button>
                  <n-button size="tiny" quaternary :disabled="idx === draft.elements.length - 1" @click="moveLayer(idx, 1)">↓</n-button>
                  <n-button v-if="isDeletable(el)" size="tiny" text type="error" @click="removeElement(el.id)">删</n-button>
                </div>
              </div>
            </div>
          </n-tab-pane>
        </n-tabs>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'
import type { OrderListItem } from '@/types'
import {
  compressImageFile,
  createDefaultSalesNoteTemplate,
  createImageElement,
  createTextElement,
  DYNAMIC_VAR_HINTS,
  getCachedShopInfo,
  loadSalesNoteTemplate,
  PAPER_SIZES,
  SAMPLE_SALES_ORDER,
  saveSalesNoteTemplate,
  type MetaElement,
  type SalesNoteElement,
  type SalesNoteTemplate,
  type SalesPaperPreset,
  type TableElement,
  type TextElement,
} from '@/utils/salesNoteTemplate'
import {
  computeCanvasMetrics,
  copyCanvasImage,
  downloadCanvasImage,
  drawOrderReceiptCanvasAsync,
} from '@/utils/orderReceiptImage'

const props = defineProps<{
  previewOrder?: OrderListItem | null
}>()

const emit = defineEmits<{
  saved: [template: SalesNoteTemplate]
}>()

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const RESIZE_DIRS: ResizeDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

const message = useMessage()
const saving = ref(false)
const draft = ref<SalesNoteTemplate>(createDefaultSalesNoteTemplate())
const selectedId = ref<string | null>('title')
const inspectorTab = ref<'props' | 'layers'>('props')
const zoom = ref(0.75)
const snapGrid = ref(true)
const previewUrl = ref('')
let previewCanvas: HTMLCanvasElement | null = null
let renderSeq = 0

const stageWrapRef = ref<HTMLDivElement | null>(null)
const newImgInputRef = ref<HTMLInputElement | null>(null)
const replaceImgInputRef = ref<HTMLInputElement | null>(null)

const paperOptions: { label: string; value: SalesPaperPreset }[] = [
  { label: '241×140 横向二联单', value: 'half_241x140' },
  { label: '241×280 整张单', value: 'full_241x280' },
  { label: 'A4 纵向 (210×297)', value: 'a4' },
  { label: '自定义尺寸', value: 'custom' },
]

const alignOptions = [
  { label: '左对齐', value: 'left' },
  { label: '居中', value: 'center' },
  { label: '右对齐', value: 'right' },
]

const alignShortOptions = [
  { label: '左', value: 'left' },
  { label: '中', value: 'center' },
  { label: '右', value: 'right' },
]

const metaColumnOptions = [
  { label: '3 列对齐', value: 3 },
  { label: '4 列对齐', value: 4 },
  { label: '2 列对齐', value: 2 },
  { label: '流式紧排', value: 0 },
]

const activeOrder = computed<OrderListItem>(() => props.previewOrder || SAMPLE_SALES_ORDER)
const metrics = computed(() => computeCanvasMetrics(activeOrder.value, draft.value))
const visibleElements = computed(() => draft.value.elements.filter((e) => e.visible))
const selectedEl = computed(() => draft.value.elements.find((e) => e.id === selectedId.value) || null)

function typeLabel(t: SalesNoteElement['type']) {
  const map: Record<SalesNoteElement['type'], string> = {
    title: '标题',
    meta: '页眉',
    table: '表格',
    settlement: '结算',
    text: '文本',
    image: '图片',
  }
  return map[t]
}

function isDeletable(el: SalesNoteElement) {
  return el.type === 'text' || el.type === 'image'
}

function selectLayer(id: string) {
  selectedId.value = id
  inspectorTab.value = 'props'
}

function layerBoxStyle(el: SalesNoteElement) {
  const tableEl = draft.value.elements.find((e) => e.type === 'table' && e.visible)
  const shift = tableEl && el.id !== tableEl.id && el.y >= metrics.value.tableBottom - 4 ? metrics.value.overflowY : 0
  const displayH = el.type === 'table' ? el.h + metrics.value.overflowY : el.h
  return {
    left: `${el.x * zoom.value}px`,
    top: `${(el.y + shift) * zoom.value}px`,
    width: `${el.w * zoom.value}px`,
    height: `${displayH * zoom.value}px`,
  }
}

// ---------- 拖动与 8 向缩放 ----------
interface DragState {
  id: string
  mode: 'move' | 'resize'
  dir?: ResizeDir
  startClientX: number
  startClientY: number
  origX: number
  origY: number
  origW: number
  origH: number
}

const dragState = ref<DragState | null>(null)

const snap = (v: number) => (snapGrid.value ? Math.round(v / 4) * 4 : Math.round(v))

function startDrag(el: SalesNoteElement, e: PointerEvent) {
  selectedId.value = el.id
  inspectorTab.value = 'props'
  dragState.value = {
    id: el.id,
    mode: 'move',
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: el.x,
    origY: el.y,
    origW: el.w,
    origH: el.h,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
}

function startResize(el: SalesNoteElement, dir: ResizeDir, e: PointerEvent) {
  selectedId.value = el.id
  dragState.value = {
    id: el.id,
    mode: 'resize',
    dir,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: el.x,
    origY: el.y,
    origW: el.w,
    origH: el.h,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
}

function onPointerMove(e: PointerEvent) {
  const st = dragState.value
  if (!st) return
  const el = draft.value.elements.find((item) => item.id === st.id)
  if (!el) return
  const dx = (e.clientX - st.startClientX) / zoom.value
  const dy = (e.clientY - st.startClientY) / zoom.value
  const maxW = metrics.value.width
  const maxH = Math.max(metrics.value.height, draft.value.heightMm * 4)

  if (st.mode === 'move') {
    el.x = Math.max(0, Math.min(maxW - el.w, snap(st.origX + dx)))
    el.y = Math.max(0, Math.min(maxH - 20, snap(st.origY + dy)))
    return
  }

  const dir = st.dir!
  let nx = st.origX
  let ny = st.origY
  let nw = st.origW
  let nh = st.origH

  if (dir.includes('e')) nw = Math.max(24, Math.min(maxW - nx, snap(st.origW + dx)))
  if (dir.includes('s')) nh = Math.max(20, snap(st.origH + dy))
  if (dir.includes('w')) {
    const right = st.origX + st.origW
    nx = Math.max(0, Math.min(right - 24, snap(st.origX + dx)))
    nw = right - nx
  }
  if (dir.includes('n')) {
    const bottom = st.origY + st.origH
    ny = Math.max(0, Math.min(bottom - 20, snap(st.origY + dy)))
    nh = bottom - ny
  }

  el.x = nx
  el.y = ny
  el.w = nw
  el.h = nh
}

function onPointerUp() {
  dragState.value = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
}

function onKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
  const el = selectedEl.value
  if (!el) return
  const step = e.shiftKey ? 10 : 1
  if (e.key === 'ArrowLeft') { e.preventDefault(); el.x = Math.max(0, el.x - step) }
  else if (e.key === 'ArrowRight') { e.preventDefault(); el.x = Math.min(metrics.value.width - el.w, el.x + step) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); el.y = Math.max(0, el.y - step) }
  else if (e.key === 'ArrowDown') { e.preventDefault(); el.y += step }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && isDeletable(el)) {
    e.preventDefault()
    removeElement(el.id)
  }
}

// ---------- 图层与工具栏操作 ----------
function onPaperChange(val: SalesPaperPreset) {
  draft.value.paper = val
  if (val !== 'custom') {
    draft.value.widthMm = PAPER_SIZES[val].width
    draft.value.heightMm = PAPER_SIZES[val].height
  }
  void nextTick(fitZoom)
}

function stepZoom(delta: number) {
  zoom.value = Math.min(1.5, Math.max(0.4, Math.round((zoom.value + delta) * 100) / 100))
}

function fitZoom() {
  const wrap = stageWrapRef.value
  if (!wrap) return
  const availW = Math.max(300, wrap.clientWidth - 40)
  const ratio = Math.min(1.15, Math.max(0.45, availW / metrics.value.width))
  zoom.value = Math.round(ratio * 100) / 100
}

function addTextLayer() {
  const el = createTextElement(metrics.value.width, metrics.value.height)
  draft.value.elements.push(el)
  selectLayer(el.id)
}

function triggerUploadNewImage() {
  newImgInputRef.value?.click()
}

async function onNewImageSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const dataUrl = await compressImageFile(file)
    const el = createImageElement(dataUrl, file.name.replace(/\.[^.]+$/, '') || '收款码', metrics.value.width, metrics.value.height)
    draft.value.elements.push(el)
    selectLayer(el.id)
    message.success('图片已添加到画布，可自由拖动和缩放')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '图片处理失败')
  }
}

function triggerReplaceImage() {
  replaceImgInputRef.value?.click()
}

async function onReplaceImageSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !selectedEl.value || selectedEl.value.type !== 'image') return
  try {
    selectedEl.value.src = await compressImageFile(file)
    message.success('图片已更新')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '图片处理失败')
  }
}

function removeElement(id: string) {
  const idx = draft.value.elements.findIndex((e) => e.id === id)
  if (idx < 0) return
  draft.value.elements.splice(idx, 1)
  if (selectedId.value === id) selectedId.value = null
}

function moveLayer(idx: number, delta: number) {
  const target = idx + delta
  if (target < 0 || target >= draft.value.elements.length) return
  const arr = [...draft.value.elements]
  const [item] = arr.splice(idx, 1)
  arr.splice(target, 0, item)
  draft.value.elements = arr
}

function moveTableCol(table: TableElement, idx: number, delta: number) {
  const target = idx + delta
  if (target < 0 || target >= table.columns.length) return
  const cols = [...table.columns]
  const [moved] = cols.splice(idx, 1)
  cols.splice(target, 0, moved)
  table.columns = cols
}

function appendVar(el: TextElement, token: string) {
  el.content = (el.content || '') + token
}

function splitMetaIntoLayers(meta: MetaElement) {
  const defs: { enabled: boolean; name: string; content: string; hideEmpty?: boolean }[] = [
    { enabled: meta.fields.customer, name: '客户', content: '客户：{{客户}}' },
    { enabled: meta.fields.date, name: '下单日期', content: '日期：{{日期}}' },
    { enabled: meta.fields.orderNo, name: '单据编号', content: '单据编号：{{单号}}' },
    { enabled: meta.fields.deliveryMode, name: '送货方式', content: '送货方式：{{送货方式}}' },
    { enabled: meta.fields.phone, name: '客户电话', content: '客户电话：{{客户电话}}' },
    { enabled: meta.fields.salesName, name: '业务员', content: '业务员：{{业务员}}' },
    { enabled: meta.fields.deliveredAt, name: '送达时间', content: '送达时间：{{送达时间}}', hideEmpty: true },
  ].filter((item) => item.enabled)

  if (!defs.length) {
    message.warning('请先勾选至少一个页眉字段')
    return
  }

  const colCount = meta.columns && meta.columns > 0 ? meta.columns : 3
  const colW = Math.floor(meta.w / colCount)
  const created: TextElement[] = defs.map((item, idx) => {
    const colIdx = idx % colCount
    const rowIdx = Math.floor(idx / colCount)
    return {
      id: `meta_${Date.now().toString(36)}_${idx}`,
      type: 'text',
      name: item.name,
      x: Math.round(meta.x + colIdx * colW),
      y: Math.round(meta.y + rowIdx * meta.lineHeight),
      w: Math.max(120, colW - 8),
      h: Math.max(24, meta.lineHeight),
      visible: true,
      content: item.content,
      fontSize: meta.fontSize,
      bold: false,
      align: 'left',
      color: meta.color,
      lineHeight: meta.lineHeight,
      hideIfEmptyVar: Boolean(item.hideEmpty),
    }
  })

  meta.visible = false
  const insertAt = draft.value.elements.findIndex((e) => e.id === meta.id)
  draft.value.elements.splice(insertAt >= 0 ? insertAt + 1 : draft.value.elements.length, 0, ...created)
  selectLayer(created[0].id)
  message.success(`已拆分为 ${created.length} 个独立字段图层，可任意拖动摆放`)
}

function centerHorizontally(el: SalesNoteElement) {
  el.x = Math.max(0, Math.round((metrics.value.width - el.w) / 2))
}

function fillFullWidth(el: SalesNoteElement) {
  el.x = 36
  el.w = Math.max(80, metrics.value.width - 72)
}

// ---------- 渲染与保存 ----------
let renderTimer: number | null = null

function scheduleRender() {
  if (renderTimer !== null) window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(() => {
    renderTimer = null
    void renderPreview()
  }, 16)
}

async function renderPreview() {
  const seq = ++renderSeq
  const canvas = await drawOrderReceiptCanvasAsync(activeOrder.value, draft.value, {
    showHiddenPlaceholders: true,
  })
  if (seq !== renderSeq) return
  previewCanvas = canvas
  previewUrl.value = canvas.toDataURL('image/png')
}

async function copyPreview() {
  const cleanCanvas = await drawOrderReceiptCanvasAsync(activeOrder.value, draft.value, {
    showHiddenPlaceholders: false,
  })
  const ok = await copyCanvasImage(cleanCanvas)
  if (ok) message.success('预览图已复制，可直接粘贴到微信')
  else message.warning('当前环境不支持复制图片，请点击「下载」')
}

async function downloadPreview() {
  const cleanCanvas = await drawOrderReceiptCanvasAsync(activeOrder.value, draft.value, {
    showHiddenPlaceholders: false,
  })
  downloadCanvasImage(cleanCanvas, `销售单预览-${activeOrder.value.order_no}.png`)
  message.success('图片已开始下载')
}

function resetDefault() {
  draft.value = createDefaultSalesNoteTemplate(getCachedShopInfo())
  selectedId.value = 'title'
  message.info('已恢复默认模板（点击「保存模板」后生效）')
}

async function save() {
  const tableEl = draft.value.elements.find((e): e is TableElement => e.type === 'table')
  if (tableEl && tableEl.visible && !tableEl.columns.some((c) => c.visible)) {
    message.warning('商品明细表至少保留一列')
    return
  }
  saving.value = true
  try {
    const saved = await saveSalesNoteTemplate(draft.value)
    draft.value = JSON.parse(JSON.stringify(saved))
    message.success('销售单模板已保存')
    emit('saved', saved)
  } finally {
    saving.value = false
  }
}

watch(draft, scheduleRender, { deep: true })
watch(activeOrder, scheduleRender)

onMounted(async () => {
  const loaded = await loadSalesNoteTemplate(true)
  draft.value = JSON.parse(JSON.stringify(loaded))
  await renderPreview()
  await nextTick()
  fitZoom()
})

onBeforeUnmount(() => {
  onPointerUp()
  if (renderTimer !== null) window.clearTimeout(renderTimer)
})
</script>

<style scoped>
.designer-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  outline: none;
}
.designer-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 8px 12px;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
}
.toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.toolbar-right {
  margin-left: auto;
}
.x-sep,
.unit-label {
  font-size: 12px;
  color: var(--text-3, #6b7280);
}
.zoom-text {
  font-size: 12px;
  min-width: 38px;
  text-align: center;
  color: var(--text-2, #4b5563);
}
.designer-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 12px;
  align-items: start;
}
.stage-wrap {
  min-height: 540px;
  max-height: 76vh;
  overflow: auto;
  padding: 20px;
  background: var(--bg-subtle);
  border: 1px solid var(--border, #d8dee9);
  border-radius: 8px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}
.canvas-paper {
  position: relative;
  flex-shrink: 0;
  background: #fff;
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.14);
  user-select: none;
}
.canvas-paper.show-grid::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(rgba(148, 163, 184, 0.28) 1px, transparent 1px);
  background-size: 16px 16px;
}
.paper-img {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.layer-box {
  position: absolute;
  box-sizing: border-box;
  border: 1px dashed transparent;
  cursor: move;
  z-index: 2;
}
.layer-box:hover {
  border-color: rgba(37, 99, 235, 0.55);
  background: rgba(37, 99, 235, 0.04);
}
.layer-box.selected {
  border: 1.5px solid #2563eb;
  background: rgba(37, 99, 235, 0.06);
  z-index: 4;
}
.layer-tag {
  position: absolute;
  top: -18px;
  left: -1px;
  font-size: 10px;
  line-height: 16px;
  padding: 0 5px;
  border-radius: 2px;
  background: #2563eb;
  color: #fff;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
}
.layer-box:hover .layer-tag,
.layer-box.selected .layer-tag {
  opacity: 1;
}
.coord-badge {
  position: absolute;
  bottom: -18px;
  right: -1px;
  font-size: 10px;
  line-height: 16px;
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(15, 23, 42, 0.78);
  color: #fff;
  white-space: nowrap;
  pointer-events: none;
}
.resize-handle {
  position: absolute;
  width: 8px;
  height: 8px;
  background: #fff;
  border: 1.5px solid #2563eb;
  border-radius: 1px;
  z-index: 5;
}
.handle-nw { top: -5px; left: -5px; cursor: nwse-resize; }
.handle-n { top: -5px; left: 50%; transform: translateX(-50%); cursor: ns-resize; }
.handle-ne { top: -5px; right: -5px; cursor: nesw-resize; }
.handle-e { top: 50%; right: -5px; transform: translateY(-50%); cursor: ew-resize; }
.handle-se { bottom: -5px; right: -5px; cursor: nwse-resize; }
.handle-s { bottom: -5px; left: 50%; transform: translateX(-50%); cursor: ns-resize; }
.handle-sw { bottom: -5px; left: -5px; cursor: nesw-resize; }
.handle-w { top: 50%; left: -5px; transform: translateY(-50%); cursor: ew-resize; }

.inspector-panel {
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  padding: 10px 12px;
  max-height: 76vh;
  overflow: auto;
}
.empty-inspector {
  padding: 12px 4px;
  font-size: 13px;
  color: var(--text-2, #4b5563);
  line-height: 1.6;
}
.tip-sub {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--text-3, #6b7280);
}
.prop-scroll {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.prop-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.prop-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--bg-subtle, #f8fafc);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 6px;
}
.block-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-1, #1f2937);
}
.quick-align {
  display: flex;
  gap: 2px;
}
.xywh-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.xywh-grid label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--text-3, #6b7280);
}
.p-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-2, #4b5563);
}
.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.three-col {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.inline-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.v-center {
  display: flex;
  align-items: flex-end;
  padding-bottom: 4px;
}
.check-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.col-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.col-item {
  display: grid;
  grid-template-columns: 22px minmax(64px, 1fr) 54px 52px 46px;
  gap: 4px;
  align-items: center;
}
.mini-sort {
  display: flex;
  align-items: center;
  gap: 1px;
}
.var-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.var-label {
  font-size: 11px;
  color: var(--text-3, #6b7280);
}
.img-thumb-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.img-thumb {
  width: 64px;
  height: 64px;
  object-fit: contain;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 4px;
  background: #fff;
}
.img-thumb.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: var(--text-3, #9ca3af);
}
.layer-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.layer-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid transparent;
  cursor: pointer;
  font-size: 13px;
}
.layer-row:hover {
  background: var(--bg-subtle, #f8fafc);
}
.layer-row.active {
  background: var(--primary-soft);
  border-color: var(--primary-border);
  color: var(--text-1);
}
.layer-row-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.layer-row-type {
  font-size: 11px;
  color: var(--text-3, #6b7280);
}
@media (max-width: 1120px) {
  .designer-body {
    grid-template-columns: 1fr;
  }
}
</style>
