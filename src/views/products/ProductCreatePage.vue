<template>
  <div class="page-container product-create-page">
    <div class="page-header sticky-header">
      <div class="header-left">
        <h2 class="page-title">{{ isEdit ? '编辑商品' : '新建商品' }}</h2>
        <span v-if="form.code" class="header-sub">{{ form.code }}</span>
      </div>
      <div class="header-actions">
        <span v-if="pendingUploads">上传中（剩余 {{ pendingUploads }} 张）</span>
        <n-button size="small" :disabled="saving" @click="cancelForm">取消</n-button>
        <n-button size="small" type="primary" :loading="saving" :disabled="!ready || !!pendingUploads || !!attrError || confirming" @click="onSave">保存商品</n-button>
      </div>
    </div>

    <n-alert v-if="loadFailed" type="error">
      商品或规格加载不完整，已暂停保存。<n-button size="small" @click="loadForm">重试</n-button>
    </n-alert>
    <div v-else-if="!ready">正在加载商品信息和全部规格…</div>
    <div v-else class="create-stack" :inert="saving || undefined">
      <!-- 1. 基础信息：12 栏高密度栅格，2 行收口 -->
      <section class="card-section compact-card">
        <div class="section-head">
          <h3 class="section-title">基础信息</h3>
          <span class="section-tip">分类需选最末级；临时拿货商品需指定默认供应商</span>
        </div>
        <div class="base-grid">
          <div class="field-item span-5">
            <label class="field-label required">商品名称</label>
            <n-input v-model:value="form.name" size="small" placeholder="请输入商品标题，如 大红八角（箱装）" />
          </div>
          <div class="field-item span-3">
            <label class="field-label">SPU ID</label>
            <n-input v-model:value="form.code" size="small" placeholder="自定义编号，便于检索" />
          </div>
          <div class="field-item span-4">
            <label class="field-label">商品分类</label>
            <!-- 单选 n-cascader 的 value 是叶子分类 id（非路径数组），直接绑定 form.category_id -->
            <n-cascader filterable :filter="pinyinCascaderFilter"
              v-model:value="form.category_id"
              :options="cascaderOptions"
              size="small"
              placeholder="选择最末级分类"
              clearable
              show-path
              style="width: 100%"
            />
          </div>

          <div class="field-item span-5">
            <label class="field-label">默认货源</label>
            <n-radio-group v-model:value="form.supply_mode" size="small" class="supply-radio-group">
              <n-radio-button value="self">店家自己（记库存）</n-radio-button>
              <n-radio-button value="temp_pick">临时拿货（记应付）</n-radio-button>
            </n-radio-group>
          </div>
          <div class="field-item span-5">
            <label class="field-label" :class="{ required: form.supply_mode === 'temp_pick' }">默认供应商</label>
            <n-select
              v-model:value="form.supplier_id"
              :options="supplierOptions"
              size="small"
              filterable :filter="pinyinSelectFilter"
              :placeholder="form.supply_mode === 'temp_pick' ? '请选择同市场拿货供应商（必填）' : '不选则默认自营（0）'"
              clearable
            />
          </div>
          <div class="field-item span-2">
            <label class="field-label">上架小程序</label>
            <div class="switch-inline">
              <n-switch v-model:value="form.is_miniprogram" size="small" />
              <span class="switch-text" :class="{ active: form.is_miniprogram }">
                {{ form.is_miniprogram ? '已上架' : '未上架' }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 2. 规格与定价：销售单位与拆零 + 业务规格属性 + SKU 紧凑表格一体 -->
      <section class="card-section compact-card">
        <div class="section-head">
          <div class="section-head-left">
            <h3 class="section-title">规格与定价</h3>
            <n-tag size="small" :bordered="false" type="info">{{ skuList.length }} 个 SKU</n-tag>
            <n-tag size="small" :bordered="false" type="success">库存基础单位：{{ effectiveBaseUnit }}</n-tag>
          </div>
          <span class="section-tip">默认生成主单位 SKU，可手动开启拆零并叠加业务属性自动乘积；同业务属性下大小单位共用库存</span>
        </div>

        <!-- 销售单位与拆零设置 -->
        <div class="unit-split-bar">
          <div class="unit-split-field">
            <span class="unit-split-label required">主单位</span>
            <n-auto-complete
              v-model:value="form.main_unit"
              :options="mainUnitOptions"
              size="small"
              placeholder="默认 件"
              style="width: 100px"
            />
          </div>
          <div class="unit-split-field">
            <span class="unit-split-label">开启拆零</span>
            <n-switch :value="form.enable_split" size="small" @update:value="toggleSplit" />
            <span class="unit-split-hint">{{ form.enable_split ? '已开启更小单位' : '仅按主单位售卖' }}</span>
          </div>
          <template v-if="form.enable_split">
            <div class="unit-split-field">
              <span class="unit-split-label required">拆零单位</span>
              <n-auto-complete
                v-model:value="form.split_unit"
                :options="splitUnitOptions"
                size="small"
                placeholder="斤 / 瓶 / 包"
                style="width: 108px"
              />
            </div>
            <div class="unit-split-field">
              <span class="unit-split-label required">换算</span>
              <span class="ratio-text">1 {{ (form.main_unit || '件').trim() || '件' }} =</span>
              <n-input-number
                v-model:value="form.split_ratio"
                :precision="2"
                :min="1.01"
                :show-button="false"
                size="small"
                placeholder="如 40 或 6"
                style="width: 96px"
              />
              <span class="ratio-text">{{ (form.split_unit || '斤').trim() || '斤' }}</span>
            </div>
          </template>
        </div>

        <div class="attr-box">
          <div class="attr-box-head">
            <span class="attr-box-title">其他业务属性（可选）</span>
            <span class="section-tip">如 干度：足干 / 九成干，回车继续添加；不同业务属性将独立统计库存</span>
          </div>
          <div v-for="(attr, i) in attrs" :key="attr.id" class="attr-row">
            <n-input
              v-model:value="attr.name"
              size="small"
              placeholder="属性名，如 干度"
              class="attr-name-input"
              @keyup.enter="focusValue(i as number, 0)"
            />
            <span class="attr-colon">:</span>
            <div class="attr-values">
              <div v-for="(v, vi) in attr.values" :key="v.id" class="attr-value-item">
                <n-input
                  :ref="(el: any) => setValueRef(i as number, vi as number, el)"
                  v-model:value="v.text"
                  size="small"
                  placeholder="属性值，如 足干"
                  class="attr-val-input"
                  @keyup.enter="focusValue(i as number, (vi as number) + 1)"
                />
                <!-- 末尾空白值是待输入框，不显示删除 -->
                <button
                  v-if="v.text.trim()"
                  type="button"
                  class="attr-val-del"
                  title="删除属性值"
                  @click="removeValue(i as number, vi as number)"
                >×</button>
              </div>
            </div>
            <!-- 末尾空白属性行是待输入行，不显示移除 -->
            <n-button
              v-if="attr.name?.trim() || attr.values.some(v => v.text.trim()) || i !== attrs.length - 1"
              text
              size="small"
              type="error"
              @click="removeAttribute(i as number)"
            >移除</n-button>
          </div>
        </div>

        <n-alert v-if="attrError" type="warning">{{ attrError }}</n-alert>
        <n-alert v-if="previewFailed" type="warning">价格试算失败，请核对输入或重新试算。<n-button text @click="previewRetry++">重试</n-button></n-alert>
        <div v-if="skuList.length" class="sku-table">
          <div class="sku-thead">
            <span>规格</span>
            <span>换算 / 小数</span>
            <span>成本价</span>
            <span>建议售价规则</span>
            <span>最低售价规则</span>
            <span>条码</span>
            <span>状态</span>
          </div>
          <div v-for="(sku, index) in visibleSkus" :key="sku.key" class="sku-tr">
            <div class="sku-cell cell-specs">
              <div class="spec-tags">
                <n-tag
                  v-for="(value, key) in sku.specs"
                  :key="key"
                  size="small"
                  :bordered="false"
                  :type="key === '规格' ? 'info' : 'default'"
                >
                  {{ key }}：{{ value }}
                </n-tag>
              </div>
            </div>

            <div class="sku-cell">
              <div class="unit-input-wrap">
                <n-input-number v-model:value="sku.base_qty" :disabled="!form.enable_split || sku.specs[UNIT_SPEC_KEY] === effectiveBaseUnit" :precision="2" :min="0.01" :show-button="false" size="small" />
                <span class="unit-suffix">{{ effectiveBaseUnit }}</span>
              </div>
              <label class="cell-sub-toggle">
                <n-switch v-model:value="sku.allow_decimal" size="small" />
                <span>允许小数</span>
              </label>
            </div>

            <div class="sku-cell">
              <n-input-number v-model:value="sku.cost_price" :precision="4" :min="0" :show-button="false" size="small" placeholder="成本价">
                <template #prefix>¥</template>
              </n-input-number>
              <div class="cell-sub-metric" :class="{ 'cost-warning': isRowCostMismatch(sku) }">
                折合 ¥{{ previews[skuOffset + index]?.cost_per_base_unit ?? '—' }}/{{ effectiveBaseUnit }}
              </div>
            </div>

            <div class="sku-cell">
              <div class="price-combo">
                <n-select v-model:value="sku.price_method" :options="priceMethodOpts" size="small" class="method-select" />
                <n-input-number v-model:value="sku.price_value" :precision="4" :show-button="false" size="small" class="val-input" />
              </div>
              <div class="cell-sub-metric suggested-price">
                预估 ¥{{ previews[skuOffset + index]?.suggested_price ?? '—' }}
              </div>
            </div>

            <div class="sku-cell">
              <div class="price-combo">
                <n-select v-model:value="sku.min_price_method" :options="priceMethodOpts" size="small" class="method-select" />
                <n-input-number v-model:value="sku.min_price_value" :precision="4" :show-button="false" size="small" class="val-input" />
              </div>
              <div class="cell-sub-metric">
                最低 ¥{{ previews[skuOffset + index]?.min_price ?? '—' }}
              </div>
            </div>

            <div class="sku-cell">
              <n-input
                :value="sku.barcode ?? ''"
                maxlength="50"
                placeholder="扫码枪录入"
                size="small"
                @update:value="sku.barcode = $event.trim() || null"
              />
            </div>

            <div class="sku-cell cell-status">
              <label class="cell-sub-toggle">
                <n-switch v-model:value="sku.is_enabled" size="small" />
                <span>{{ sku.is_enabled ? '启用' : '停用' }}</span>
              </label>
              <label class="cell-sub-toggle">
                <n-switch v-model:value="sku.is_miniprogram" size="small" />
                <span>小程序</span>
              </label>
            </div>
          </div>
        </div>
        <div v-else class="sku-empty-bar">在上方输入商品属性名与属性值后，这里将自动生成 SKU 行</div>

        <n-pagination v-if="skuList.length > skuPageSize" v-model:page="skuPage"
          :page-size="skuPageSize" :item-count="skuList.length" />

        <n-alert v-if="costMismatch" type="warning" :bordered="false" class="cost-alert">
          同规格组内各包装单位折合每基础单位的成本相差超过 30%，请确认换算数量没有填错（不阻止保存）。
        </n-alert>
      </section>

      <!-- 3. 商品图片：左右并排双栏 -->
      <section class="media-grid">
        <div class="card-section compact-card">
          <div class="section-head">
            <h3 class="section-title">主图上传（{{ form.main_images.length }}/5）</h3>
            <span class="section-tip">拖动排序，首张为封面</span>
          </div>
          <div class="img-grid">
            <div
              v-for="(url, i) in (form.main_images as string[])"
              :key="url"
              class="img-item"
              :class="{ dragging: dragFrom && dragFrom.key === 'main' && dragFrom.index === i }"
              draggable="true"
              @dragstart="onDragStart('main', i)"
              @dragover.prevent
              @drop.prevent="onDrop('main', i)"
              @dragend="onDragEnd"
            >
              <img :src="url" alt="主图" draggable="false" />
              <span v-if="i === 0" class="img-badge">封面</span>
              <button class="img-remove" type="button" title="删除" @click.stop="removeImg('main', i)">×</button>
            </div>
            <n-upload
              v-if="form.main_images.length < 5"
              :show-file-list="false"
              multiple
              accept="image/*"
              :custom-request="uploadMain"
            >
              <div class="img-add"><span class="plus">＋</span><span>上传主图</span></div>
            </n-upload>
          </div>
        </div>

        <div class="card-section compact-card">
          <div class="section-head">
            <h3 class="section-title">详情图上传（{{ form.detail_images.length }}/10）</h3>
            <div class="section-head-right">
              <span class="section-tip">拖动调整拼接顺序</span>
              <n-button v-if="form.detail_images.length" text size="small" type="primary" @click="showDetailPreview = true">
                预览长图
              </n-button>
            </div>
          </div>
          <div class="img-grid">
            <div
              v-for="(url, i) in (form.detail_images as string[])"
              :key="url"
              class="img-item"
              :class="{ dragging: dragFrom && dragFrom.key === 'detail' && dragFrom.index === i }"
              draggable="true"
              @dragstart="onDragStart('detail', i)"
              @dragover.prevent
              @drop.prevent="onDrop('detail', i)"
              @dragend="onDragEnd"
            >
              <img :src="url" alt="详情图" draggable="false" />
              <button class="img-remove" type="button" title="删除" @click.stop="removeImg('detail', i)">×</button>
            </div>
            <n-upload
              v-if="form.detail_images.length < 10"
              :show-file-list="false"
              multiple
              accept="image/*"
              :custom-request="uploadDetail"
            >
              <div class="img-add"><span class="plus">＋</span><span>上传详情图</span></div>
            </n-upload>
          </div>
        </div>
      </section>
    </div>

    <n-modal v-model:show="showDetailPreview" preset="card" title="详情长图预览" style="width: 460px; max-width: 92vw">
      <div class="long-image-preview">
        <img v-for="url in form.detail_images" :key="url" :src="url" alt="详情图" />
      </div>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { pinyinCascaderFilter, pinyinSelectFilter } from '@/utils/pinyin'
import { h, ref, reactive, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMessage, useDialog, type UploadFileInfo } from 'naive-ui'
import { productApi, categoryApi, uploadApi, vendorApi, fetchAllPages, PAGE_SIZE } from '@/api'
import { useTabsStore } from '@/stores/tabs'
import type { PricePreviewResult, Vendor, Category, PriceImpact, PriceMethod, SkuUpsertPayload, SpuSavePayload } from '@/types'
import { confirmAction } from '@/utils/confirm'
import { useWarningNotifier } from '@/utils/warnings'

interface SkuRow {
  key: string
  id?: number
  specs: Record<string, string>
  cost_price: number
  price_method: PriceMethod
  price_value: number
  is_enabled: boolean
  is_miniprogram: boolean
  base_qty: number
  allow_decimal: boolean
  min_price_method: PriceMethod
  min_price_value: number
  /** 条码、换算备注：编辑页要原样带回，否则整体保存会把它们清空 */
  barcode: string | null
  remark: string | null
}

const route = useRoute()
const router = useRouter()
const message = useMessage()
const notifyWarnings = useWarningNotifier()
const dialog = useDialog()
const saving = ref(false)
const showDetailPreview = ref(false)
const categoryTree = ref<Category[]>([])
const skuList = ref<SkuRow[]>([])
const skuPageSize = 50
const skuPage = ref(1)
const skuOffset = computed(() => (skuPage.value - 1) * skuPageSize)
const visibleSkus = computed(() => skuList.value.slice(skuOffset.value, skuOffset.value + skuPageSize))
watch(() => skuList.value.length, () => { skuPage.value = 1 })
// 供应商下拉选项：GET /vendors（Apifox 505911554）
const suppliers = ref<Vendor[]>([])
const supplierOptions = computed(() => suppliers.value
  .filter(v => form.supply_mode !== 'temp_pick' || v.type === 'market')
  .map(v => ({ label: v.name, value: v.id })))

const UNIT_SPEC_KEY = '规格'
const WEIGHT_UNITS = new Set(['斤', '两', '公斤', '千克', '克', 'kg', 'g'])

// 缓存标签切换时全局 route 会变化，当前表单始终属于打开它时的商品。
const tabs = useTabsStore()
const tabKey = tabs.getTabKey(route)
const editId = Number(route.params.id)
const isEdit = !!editId
const ready = ref(false)
const loadFailed = ref(false)
const confirming = ref(false)
const pendingUploads = ref(0)
let initialState = ''
let initialSpecs = ''
function specSnapshot() {
  return JSON.stringify([form.main_unit, form.enable_split, form.split_unit, form.split_ratio, attrs.value, skuList.value])
}
let localId = 0
function draftAttr(name = '', values: string[] = []) {
  return { id: ++localId, name, values: [...values, ''].map(text => ({ id: ++localId, text })) }
}
const attrs = ref([draftAttr()])
const loadedBaseUnit = ref('')

const form = reactive<any>({
  id: 0,
  code: '',
  name: '',
  category_id: null,
  brand: '',
  shelf_life_days: null,
  description: '',
  status: 1,
  is_miniprogram: false,
  base_unit: '件',
  main_unit: '件',
  enable_split: false,
  split_unit: '斤',
  split_ratio: null as number | null,
  supply_mode: 'self' as 'self' | 'temp_pick',
  supplier_id: null as number | null,
  main_images: [] as string[],
  detail_images: [] as string[],
})

const priceMethodOpts = [
  { label: '百分比', value: 'percent' },
  { label: '固定金额', value: 'amount' },
]

function mapCats(nodes: Category[]): any[] {
  return nodes.map((n) => ({
    label: n.name,
    value: n.id,
    children: n.children && n.children.length ? mapCats(n.children) : undefined,
  }))
}

const cascaderOptions = computed(() => mapCats(categoryTree.value))

const mainUnitOptions = ['件', '箱', '袋', '桶', '提'].map((u) => ({ label: u, value: u }))
const splitUnitOptions = ['斤', '瓶', '包', '袋', '个', '盒', '两', '公斤'].map((u) => ({ label: u, value: u }))

/** 当前生效的库存基础单位：关拆零=主单位，开拆零=拆零单位 */
const effectiveBaseUnit = computed(() => {
  if (form.enable_split) return (form.split_unit || '斤').trim() || '斤'
  return (form.main_unit || '件').trim() || '件'
})

/** 销售单位维度取值 */
const unitValues = computed<string[]>(() => {
  const main = (form.main_unit || '件').trim() || '件'
  if (!form.enable_split) return [main]
  const sub = (form.split_unit || '斤').trim() || '斤'
  return sub === main ? [main] : [main, sub]
})

function isWeightUnit(unit: string): boolean {
  return WEIGHT_UNITS.has((unit || '').trim().toLowerCase())
}

/** 计算与后端一致的规格组键（剔除"规格"后按属性名排序拼接） */
function stockGroupKey(specs: Record<string, string>): string {
  return Object.entries(specs || {})
    .filter(([k, v]) => k.trim() && k.trim() !== UNIT_SPEC_KEY && String(v ?? '').trim())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k.trim()}:${String(v).trim()}`)
    .join('/')
}

watch(() => form.supply_mode, () => {
  if (ready.value && !supplierOptions.value.some(v => v.value === form.supplier_id)) form.supplier_id = null
})

const previews = ref<PricePreviewResult[]>([])
const previewFailed = ref(false)
const previewRetry = ref(0)
watch(() => [ready.value, previewRetry.value, skuList.value.map(r => [
  r.cost_price, r.price_method, r.price_value, r.min_price_method, r.min_price_value, r.base_qty,
])] as const, ([loaded], _, cleanup) => {
  previews.value = []
  previewFailed.value = false
  if (!loaded || !skuList.value.length || skuList.value.some(r =>
    !(r.base_qty > 0) || r.cost_price == null || r.price_value == null || r.min_price_value == null)) return
  let active = true
  const timer = setTimeout(async () => {
    try {
      const result = await productApi.pricePreview(skuList.value.map(r => ({
        cost_price: r.cost_price, price_method: r.price_method, price_value: r.price_value,
        min_price_method: r.min_price_method, min_price_value: r.min_price_value, base_qty: r.base_qty,
      })))
      if (active) previews.value = result.items
    } catch {
      if (active) previewFailed.value = true
    }
  }, 300)
  cleanup(() => { active = false; clearTimeout(timer) })
})

/** 同一 SPU 下同一规格组内各包装单位折合成本相差超过 30% 时标黄提示，不阻止保存（04 §2.4） */
const mismatchGroups = computed(() => {
  const byGroup = new Map<string, number[]>()
  for (const [i, r] of skuList.value.entries()) {
    const val = Number(previews.value[i]?.cost_per_base_unit || 0)
    if (val <= 0) continue
    const gk = stockGroupKey(r.specs)
    const arr = byGroup.get(gk) || []
    arr.push(val)
    byGroup.set(gk, arr)
  }
  const bad = new Set<string>()
  for (const [gk, vals] of byGroup.entries()) {
    if (vals.length < 2) continue
    const min = Math.min(...vals)
    if ((Math.max(...vals) - min) / min > 0.3) bad.add(gk)
  }
  return bad
})

const costMismatch = computed(() => mismatchGroups.value.size > 0)

function isRowCostMismatch(r: SkuRow): boolean {
  return mismatchGroups.value.has(stockGroupKey(r.specs))
}

function removeAttribute(i: number) {
  attrs.value.splice(i, 1)
}

function removeValue(i: number, vi: number) {
  attrs.value[i].values.splice(vi, 1)
  if (!attrs.value[i].values.some(v => v.text.trim())) removeAttribute(i)
}

// 属性值输入框引用：回车后聚焦下一个自动出现的输入框，全程无需点击加号
const valueInputRefs = new Map<string, { focus: () => void }>()
function setValueRef(i: number, vi: number, el: unknown) {
  const key = `${i}:${vi}`
  if (el) valueInputRefs.set(key, el as { focus: () => void })
  else valueInputRefs.delete(key)
}
function focusValue(i: number, vi: number) {
  nextTick(() => valueInputRefs.get(`${i}:${vi}`)?.focus())
}

// 标识只用于本地匹配，改名不改变原 SKU 的 ID、条码和定价。
const dimensions = computed(() => attrs.value.map(a => ({
  id: a.id, name: a.name.trim(),
  values: a.values.filter(v => v.text.trim()).map(v => ({ id: v.id, text: v.text.trim() })),
})).filter(a => a.name || a.values.length))

const attrError = computed(() => {
  if (form.enable_split && unitValues.value.length < 2) return '主单位和拆零单位不能相同'
  const names = new Set([UNIT_SPEC_KEY])
  let count = unitValues.value.length
  for (const a of dimensions.value) {
    if (!a.name || !a.values.length) return '请补全属性名和属性值'
    if (names.has(a.name)) return '属性名重复或使用了保留名称“规格”'
    names.add(a.name)
    if ([a.name, ...a.values.map(v => v.text)].some(s => /[:/]/.test(s))) return '属性名和值不能含半角冒号或斜杠'
    if (a.values.length > 50) return '每种属性最多 50 个值'
    if (new Set(a.values.map(v => v.text)).size !== a.values.length) return '同一属性的值不能重复'
    count *= a.values.length
    if (count > 500) return '规格组合超过 500 个，请减少属性值'
  }
  return ''
})

function validAttrs() {
  return [{ name: UNIT_SPEC_KEY, values: unitValues.value },
    ...dimensions.value.map(a => ({ name: a.name, values: a.values.map(v => v.text) }))]
}

function rowKey(specs: Record<string, string>) {
  const ids = dimensions.value.map(a => a.values.find(v => v.text === specs[a.name])?.id)
  const unit = specs[UNIT_SPEC_KEY]
  const role = unit === unitValues.value[0] ? 'main' : unit === unitValues.value[1] ? 'split' : unit
  return JSON.stringify([role, ...ids.sort((a, b) => Number(a) - Number(b))])
}

function cartesianSpecs() {
  let rows: Record<string, string>[] = [{}]
  for (const attr of validAttrs()) {
    rows = rows.flatMap(row => attr.values.map(value => ({ ...row, [attr.name]: value })))
  }
  return rows
}

function defaultBaseQtyForUnit(unit: string): number {
  const main = (form.main_unit || '件').trim() || '件'
  if (form.enable_split && unit === main) {
    return Number(form.split_ratio) > 0 ? Number(form.split_ratio) : 1
  }
  return 1
}

function defaultAllowDecimalForUnit(unit: string): boolean {
  const main = (form.main_unit || '件').trim() || '件'
  if (form.enable_split && unit === main) return false
  return isWeightUnit(unit)
}

function buildSkuList(): SkuRow[] {
  const next: SkuRow[] = []
  const byKey = new Map(skuList.value.map(r => [r.key, r]))
  for (const specs of cartesianSpecs()) {
    const key = rowKey(specs)
    const existing = byKey.get(key)
    const unit = specs[UNIT_SPEC_KEY] || ''
    next.push(
      existing
        ? { ...existing, specs }
        : {
            key,
            specs,
            cost_price: 0,
            price_method: 'percent',
            price_value: 0,
            is_enabled: true,
            is_miniprogram: false,
            base_qty: defaultBaseQtyForUnit(unit),
            allow_decimal: defaultAllowDecimalForUnit(unit),
            min_price_method: 'amount',
            min_price_value: 0,
            barcode: null,
            remark: null,
          },
    )
  }
  return next
}

let acceptedAttrs = ''
function confirmChange(title: string, content: string) {
  return new Promise<boolean>(resolve => confirmAction(dialog, {
    title, content, confirmText: '继续', onConfirm: () => resolve(true), onCancel: () => resolve(false),
  }))
}

watch(attrs, async list => {
  if (!ready.value || confirming.value) return
  for (const a of list) {
    if (!a.values.length || a.values[a.values.length - 1]?.text.trim()) a.values.push({ id: ++localId, text: '' })
  }
  if (!list.length || list[list.length - 1]?.name.trim()) list.push(draftAttr())
  if (attrError.value) return
  const rebuilt = buildSkuList()
  const keys = new Set(rebuilt.map(r => r.key))
  const removed = skuList.value.some(r => !keys.has(r.key) &&
    (r.id || r.barcode || r.cost_price || r.price_value || r.min_price_value || r.is_miniprogram || !r.is_enabled ||
      r.base_qty !== defaultBaseQtyForUnit(r.specs[UNIT_SPEC_KEY]) || r.allow_decimal !== defaultAllowDecimalForUnit(r.specs[UNIT_SPEC_KEY])))
  if (removed) {
    confirming.value = true
    const ok = await confirmChange('确认重新生成规格', '此操作会移除已录入的规格数据，是否继续？')
    confirming.value = false
    if (!ok) {
      attrs.value = JSON.parse(acceptedAttrs)
      return
    }
  }
  acceptedAttrs = JSON.stringify(list)
  skuList.value = rebuilt
}, { deep: true })

async function toggleSplit(enable: boolean) {
  if (!enable && skuList.value.some(r => r.specs[UNIT_SPEC_KEY] === effectiveBaseUnit.value &&
    (r.id || r.cost_price || r.price_value || r.min_price_value || r.barcode || r.is_miniprogram))) {
    if (!(await confirmChange('关闭拆零', '已录入的拆零规格会被移除，是否继续？'))) return
  }
  form.enable_split = enable
}

// 销售单位 / 拆零开关 / 换算比例变化时联动 SKU 列表与默认换算/小数设置
watch(
  () => [form.main_unit, form.enable_split, form.split_unit, form.split_ratio] as const,
  ([newMain, newEnable, newSplit, newRatio], [oldMain, oldEnable, oldSplit, oldRatio]) => {
    if (!ready.value || attrError.value || confirming.value) return
    form.base_unit = effectiveBaseUnit.value
    const main = (newMain || '件').trim() || '件'
    const sub = (newSplit || '斤').trim() || '斤'
    const rebuilt = buildSkuList()
    // 切换拆零开关或调整默认换算比例时，同步刷新主单位与拆零单位的默认换算与小数配置
    for (const row of rebuilt) {
      const unit = row.specs[UNIT_SPEC_KEY] || ''
      if (newEnable !== oldEnable || newMain !== oldMain || newSplit !== oldSplit) {
        if (newEnable !== oldEnable || unit !== main) row.base_qty = defaultBaseQtyForUnit(unit)
        row.allow_decimal = defaultAllowDecimalForUnit(unit)
      } else if (newRatio !== oldRatio && newEnable && unit === main && Number(newRatio) > 0) {
        if (Number(row.base_qty) === Number(oldRatio ?? 1)) {
          row.base_qty = Number(newRatio)
        }
      }
      if (newEnable && unit === sub) {
        row.base_qty = 1
      }
    }
    skuList.value = rebuilt
  },
)

// —— 图片上传与排序 ——
// 多选上传：同区域请求按选择顺序串行执行，保证图片顺序与选择顺序一致；上限在入队时校验
const IMAGE_LIMITS = { main: 5, detail: 10 }
const uploadQueues: Record<'main' | 'detail', Promise<void>> = { main: Promise.resolve(), detail: Promise.resolve() }

function uploadMain(options: any) {
  enqueueUpload('main', options)
}

function uploadDetail(options: any) {
  enqueueUpload('detail', options)
}

function enqueueUpload(kind: 'main' | 'detail', options: any) {
  const file = (options.file as UploadFileInfo).file as File | null
  if (!file) return
  pendingUploads.value++
  uploadQueues[kind] = uploadQueues[kind].then(async () => {
    const list = kind === 'main' ? form.main_images : form.detail_images
    if (list.length >= IMAGE_LIMITS[kind]) {
      message.warning(kind === 'main' ? '主图最多 5 张' : '详情图最多 10 张')
      options.onError?.()
      return
    }
    try {
      const res = await uploadApi.image(file)
      options.onFinish?.()
      if (!list.includes(res.url)) list.push(res.url)
    } catch {
      message.error(`图片「${file.name}」上传失败，请重新上传`)
      options.onError?.()
    }
  }).finally(() => { pendingUploads.value-- })
}

// 拖动排序：同区域内拖动换位，跨列表拖动忽略
const dragFrom = ref<{ key: 'main' | 'detail'; index: number } | null>(null)

function onDragStart(key: 'main' | 'detail', i: number) {
  dragFrom.value = { key, index: i }
}

function onDrop(key: 'main' | 'detail', i: number) {
  const from = dragFrom.value
  if (from && from.key === key && from.index !== i) {
    const list = key === 'main' ? form.main_images : form.detail_images
    const [url] = list.splice(from.index, 1)
    list.splice(i, 0, url)
  }
  dragFrom.value = null
}

function onDragEnd() {
  dragFrom.value = null
}

function removeImg(kind: 'main' | 'detail', i: number) {
  const list = kind === 'main' ? form.main_images : form.detail_images
  list.splice(i, 1)
}

function skuPayload(r: SkuRow): SkuUpsertPayload {
  return {
    id: r.id,
    specs: r.specs,
    cost_price: Number(r.cost_price) || 0,
    price_method: r.price_method,
    price_value: Number(r.price_value) || 0,
    is_enabled: r.is_enabled ?? true,
    is_miniprogram: !!r.is_miniprogram,
    base_qty: r.base_qty,
    allow_decimal: !!r.allow_decimal,
    min_price_method: r.min_price_method,
    min_price_value: Number(r.min_price_value) || 0,
    barcode: r.barcode || null,
    remark: r.remark || null,
  }
}

/** 已有规格的价格字段是否被改过（对比加载时的快照） */
const loadedPrices = new Map<number, string>()
const priceKey = (r: SkuRow) => [r.cost_price, r.price_method, r.price_value, r.min_price_method, r.min_price_value].join('|')

/** 保存前预览：改了成本或规则的规格，逐个看等级价变化和会低于新最低售价的专属价（pricing.md §2） */
async function previewImpacts(): Promise<{ row: SkuRow; impact: PriceImpact }[]> {
  const changed = skuList.value.filter((r) => r.id && loadedPrices.get(r.id) !== priceKey(r))
  const out: { row: SkuRow; impact: PriceImpact }[] = []
  for (const row of changed) {
    out.push({
      row,
      impact: await productApi.priceImpact(row.id as number, {
        cost_price: Number(row.cost_price) || 0,
        price_method: row.price_method,
        price_value: Number(row.price_value) || 0,
        min_price_method: row.min_price_method,
        min_price_value: Number(row.min_price_value) || 0,
      }),
    })
  }
  return out
}

function impactLines(items: { row: SkuRow; impact: PriceImpact }[]): string[] {
  const lines: string[] = []
  for (const { row, impact } of items) {
    const spec = Object.values(row.specs || {}).join(' ') || `SKU${row.id}`
    lines.push(`【${spec}】建议零售价 ${impact.suggested_before} → ${impact.suggested_after}，最低售价 ${impact.min_before} → ${impact.min_after}`)
    for (const lv of impact.levels.filter((l) => l.price_before !== l.price_after)) {
      lines.push(`　${lv.level_name}：${lv.price_before} → ${lv.price_after}${lv.clamped ? '（按最低售价）' : ''}`)
    }
    for (const a of impact.affected_customer_prices) {
      lines.push(`　⚠ ${a.customer_name} 的专属价 ${a.price} 将低于最低售价 ${a.min_price}`)
    }
  }
  return lines
}

function confirmImpacts(items: { row: SkuRow; impact: PriceImpact }[]): Promise<boolean> {
  const lines = impactLines(items)
  if (!lines.length) return Promise.resolve(true)
  return new Promise((resolve) => {
    confirmAction(dialog, {
      title: '价格变化预览',
      content: () => h('div', { style: 'max-height:360px;overflow:auto;white-space:pre-wrap;line-height:1.7;font-size:13px' }, lines.join('\n')),
      confirmText: '确认保存',
      cancelText: '取消',
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    })
  })
}

function snapshot() {
  return JSON.stringify([form, attrs.value, skuList.value])
}

async function closeForm() {
  if (tabs.activeKey === tabKey) await router.push('/spus/list')
  tabs.close(tabKey)
}

async function cancelForm() {
  if (ready.value && (pendingUploads.value || snapshot() !== initialState) &&
    !(await confirmChange('放弃修改', '未保存的内容会丢失，是否继续？'))) return
  await closeForm()
}

async function onSave() {
  if (!ready.value || saving.value || pendingUploads.value || attrError.value || confirming.value) return
  if (!form.name.trim()) {
    message.warning('请填写商品名称')
    return
  }
  const mainUnit = (form.main_unit || '').trim()
  if (!mainUnit) {
    message.warning('请填写主单位')
    return
  }
  if (form.enable_split) {
    const splitUnit = (form.split_unit || '').trim()
    if (!splitUnit) {
      message.warning('开启拆零时请填写拆零单位')
      return
    }
    if (!form.split_ratio || Number(form.split_ratio) <= 1) {
      message.warning('开启拆零时请填写有效的换算比例（> 1）')
      return
    }
  }
  const saveSpecs = !isEdit || specSnapshot() !== initialSpecs
  if (saveSpecs && !skuList.value.length) {
    message.warning('请先配置至少一个规格')
    return
  }
  for (const [i, row] of (saveSpecs ? skuList.value : []).entries()) {
    const unit = row.specs[UNIT_SPEC_KEY]
    if (unit === effectiveBaseUnit.value ? row.base_qty !== 1 :
      !form.enable_split || unit !== mainUnit || !(row.base_qty > 1)) {
      skuPage.value = Math.floor(i / skuPageSize) + 1
      message.warning(`第 ${i + 1} 行单位或换算量无效，基础单位须为 1，主包装须大于 1`)
      return
    }
    if (row.cost_price == null || row.price_value == null || row.min_price_value == null) {
      skuPage.value = Math.floor(i / skuPageSize) + 1
      message.warning(`请填写第 ${i + 1} 行成本和价格规则`)
      return
    }
  }
  // 只提示不阻止：商品已上架但没有可展示的规格
  if (form.is_miniprogram && !skuList.value.some((s) => s.is_enabled && s.is_miniprogram)) {
    message.warning('商品已上架，但没有上架的规格，小程序不会展示')
  }
  if (form.supply_mode === 'temp_pick' && !supplierOptions.value.some(v => v.value === form.supplier_id)) {
    message.warning('默认货源为「临时拿货」时，必须设置默认供应商')
    return
  }
  // 编辑已有商品时若修改了基础单位，强提示管理员保存后去库存查询手动调整余额
  if (isEdit && loadedBaseUnit.value && loadedBaseUnit.value !== effectiveBaseUnit.value) {
    const confirmed = await new Promise<boolean>((resolve) => {
      confirmAction(dialog, {
        title: '基础单位变更提醒',
        content: `基础单位将从「${loadedBaseUnit.value}」变更为「${effectiveBaseUnit.value}」。历史库存余额不会自动换算，保存后请务必前往「进货管理 → 库存查询」手动调整余额。确认继续保存吗？`,
        confirmText: '我已知晓，继续保存',
        cancelText: '取消',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      })
    })
    if (!confirmed) return
  }
  const basicPayload = {
    code: form.code.trim() || `SPU-${Date.now()}`,
    name: form.name.trim(),
    category_id: form.category_id || null,
    brand: form.brand || null,
    shelf_life_days: form.shelf_life_days || null,
    description: form.description || null,
    main_images: form.main_images,
    detail_images: form.detail_images,
    status: form.status ?? 1,
    supply_mode: form.supply_mode,
    // 未选供应商时提交 0（后端语义：0=自己/自营）
    supplier_id: form.supplier_id || 0,
    is_miniprogram: !!form.is_miniprogram,

  }
  const payload: SpuSavePayload = {
    ...basicPayload,
    sku_attributes: validAttrs(),
    base_unit: effectiveBaseUnit.value,
    main_unit: mainUnit,
    enable_split: !!form.enable_split,
    split_ratio: form.enable_split ? Number(form.split_ratio) : null,
    skus: skuList.value.map(skuPayload),
  }
  saving.value = true
  try {
    if (isEdit && !(await confirmImpacts(await previewImpacts()))) return
    // 单请求保存：SPU 与其 SKU 一起提交，后端在单事务内同步；被引用的规格只停用不删除
    const result = isEdit
      ? await productApi.updateSpu(editId, saveSpecs ? payload : basicPayload)
      : await productApi.createSpu(payload)
    message.success('已保存')
    notifyWarnings(result.warnings)
    const affected = result.affected_customer_prices || []
    if (affected.length) {
      // 消息已发给归属销售和管理员；这里列出来方便当场决定调价还是保持不变
      await new Promise<void>((resolve) => {
        confirmAction(dialog, {
          title: `${affected.length} 个专属价已低于新的最低售价`,
          content: () => h('div', { style: 'max-height:320px;overflow:auto;line-height:1.7;font-size:13px' },
            affected.map((a) => h('div', `${a.customer_name}：专属价 ${a.price}，最低售价 ${a.min_price}`))),
          confirmText: '知道了',
          showCancel: false,
          onConfirm: () => resolve(),
          onCancel: () => resolve(),
        })
      })
    }
    await closeForm()
  } finally {
    saving.value = false
  }
}

async function loadForm() {
  ready.value = false
  loadFailed.value = false
  try {
    categoryTree.value = await categoryApi.tree()
    suppliers.value = await fetchAllPages(p => vendorApi.list({ page: p, page_size: PAGE_SIZE }))
    if (isEdit) {
      const [spu, skusList] = await Promise.all([productApi.spu(editId), productApi.skus(editId)])
      if (skusList.some(s => s.cost_price == null || !s.price_method || s.price_value == null ||
        !s.min_price_method || s.min_price_value == null || s.base_qty == null)) {
        throw new Error('规格定价或换算字段缺失')
      }
      Object.assign(form, JSON.parse(JSON.stringify(spu)))
      form.is_miniprogram = !!spu.is_miniprogram
      form.status = spu.status ?? 1
      form.supply_mode = spu.supply_mode || 'self'
      form.supplier_id = spu.supplier_id || null
      form.base_unit = spu.base_unit || '件'
      loadedBaseUnit.value = form.base_unit
      form.main_unit = spu.main_unit || spu.base_unit || '件'
      form.enable_split = !!spu.enable_split
      form.split_unit = form.enable_split ? (spu.base_unit || '斤') : '斤'
      form.split_ratio = spu.split_ratio != null ? Number(spu.split_ratio) : null
      // 过滤掉由顶部"销售单位与拆零"托管的"规格"维度，仅保留业务属性
      attrs.value = (spu.sku_attributes || [])
        .filter(a => a.name !== UNIT_SPEC_KEY)
        .map(a => draftAttr(a.name, a.values))
      attrs.value.push(draftAttr())
      skuList.value = skusList.map(s => ({
        id: s.id,
        key: rowKey(s.specs || {}),
        specs: s.specs || {},
        cost_price: Number(s.cost_price),
        price_method: s.price_method,
        price_value: Number(s.price_value),
        is_enabled: s.is_enabled !== false,
        is_miniprogram: !!s.is_miniprogram,
        base_qty: Number(s.base_qty),
        allow_decimal: !!s.allow_decimal,
        min_price_method: s.min_price_method!,
        min_price_value: Number(s.min_price_value),
        barcode: s.barcode || null,
        remark: s.remark || null,
      }))
      // 存量数据若缺少属性定义，仍须逐行显示，避免同键复用输入控件。
      const rowKeys = new Set<string>()
      for (const row of skuList.value) {
        if (rowKeys.has(row.key)) row.key = `sku-${row.id}`
        rowKeys.add(row.key)
      }
      loadedPrices.clear()
      for (const r of skuList.value) if (r.id) loadedPrices.set(r.id, priceKey(r))
    } else {
      form.code = `SPU-${Date.now()}`
      skuList.value = buildSkuList()
    }
    await nextTick()
    acceptedAttrs = JSON.stringify(attrs.value)
    initialState = snapshot()
    initialSpecs = specSnapshot()
    ready.value = true
  } catch {
    loadFailed.value = true
  }
}

onMounted(loadForm)
</script>

<style scoped>
.product-create-page { display: flex; flex-direction: column; gap: 12px; }
.sticky-header {
  position: sticky; top: 0; z-index: 10;
  margin-bottom: 0; padding: 10px 16px;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px;
}
.header-left { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.header-sub { font-size: 12px; color: var(--text-3); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.header-actions { display: flex; align-items: center; gap: 8px; }

.create-stack { display: flex; flex-direction: column; gap: 12px; }
.compact-card { padding: 14px 16px; margin-bottom: 0; }

.section-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; margin-bottom: 12px;
}
.section-head-left, .section-head-right { display: flex; align-items: center; gap: 8px; }
.section-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--text-1); }
.section-tip { font-size: 12px; color: var(--text-3); }

/* 1. 基础信息：12 栏高密度栅格 */
.base-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 10px 14px;
  align-items: end;
}
.field-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.span-2 { grid-column: span 2; }
.span-3 { grid-column: span 3; }
.span-4 { grid-column: span 4; }
.span-5 { grid-column: span 5; }
.field-label { font-size: 12px; font-weight: 500; color: var(--text-2); line-height: 18px; }
.field-label.required::after { content: ' *'; color: #dc2626; }
.supply-radio-group { display: flex; width: 100%; }
.supply-radio-group :deep(.n-radio-button) { flex: 1; text-align: center; padding: 0 8px; }
.switch-inline {
  display: flex; align-items: center; gap: 8px;
  height: 28px; padding: 0 10px;
  border: 1px solid var(--border); border-radius: 6px; background: var(--bg-subtle);
}
.switch-text { font-size: 12px; color: var(--text-3); }
.switch-text.active { color: var(--primary); font-weight: 500; }

/* 2. 销售单位与拆零 + 商品属性（紧凑行内框） */
.unit-split-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px;
  padding: 10px 12px; margin-bottom: 10px;
  border: 1px solid var(--border); border-radius: 8px; background: var(--bg-subtle);
}
.unit-split-field { display: inline-flex; align-items: center; gap: 8px; }
.unit-split-label { font-size: 12px; font-weight: 500; color: var(--text-2); white-space: nowrap; }
.unit-split-label.required::after { content: ' *'; color: #dc2626; }
.unit-split-hint, .ratio-text { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.attr-box {
  padding: 10px 12px; margin-bottom: 12px;
  border: 1px solid var(--border); border-radius: 8px; background: var(--bg-subtle);
  display: flex; flex-direction: column; gap: 8px;
}
.attr-box-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.attr-box-title { font-size: 12px; font-weight: 600; color: var(--text-2); }
.attr-row { display: flex; align-items: center; gap: 8px; }
.attr-name-input { width: 128px; flex: none; }
.attr-colon { color: var(--text-3); font-weight: 600; flex: none; }
.attr-values { flex: 1; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-width: 0; }
.attr-value-item { position: relative; display: flex; align-items: center; }
.attr-val-input { width: 118px; }
.attr-val-del {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 16px; height: 16px; padding: 0; border: 0; border-radius: 50%;
  background: transparent; color: var(--text-3); font-size: 13px; line-height: 1;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
}
.attr-val-del:hover { background: rgba(220, 38, 38, 0.12); color: #dc2626; }

/* SKU 紧凑表格（7 列，统一表头） */
.sku-table {
  border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
}
.sku-thead, .sku-tr {
  display: grid;
  grid-template-columns:
    minmax(110px, 1.15fr)
    minmax(120px, 1fr)
    minmax(125px, 1.05fr)
    minmax(175px, 1.45fr)
    minmax(175px, 1.45fr)
    minmax(115px, 1fr)
    minmax(92px, 0.8fr);
  gap: 10px;
  align-items: start;
  padding: 8px 12px;
}
.sku-thead {
  background: var(--bg-subtle); border-bottom: 1px solid var(--border);
  font-size: 12px; font-weight: 600; color: var(--text-2);
}
.sku-tr { border-top: 1px solid var(--border); background: var(--bg-card); }
.sku-tr:first-of-type { border-top: 0; }
.sku-tr:hover { background: var(--bg-subtle); }
.sku-cell { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.cell-specs { padding-top: 2px; }
.spec-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.unit-input-wrap { display: flex; align-items: center; gap: 4px; }
.unit-input-wrap :deep(.n-input-number) { flex: 1; min-width: 0; }
.unit-suffix { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.price-combo { display: flex; gap: 4px; }
.method-select { width: 88px; flex: none; }
.val-input { flex: 1; min-width: 0; }
.cell-sub-metric {
  font-size: 11px; color: var(--text-3); line-height: 16px;
  font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cell-sub-toggle {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 11px; color: var(--text-2); cursor: pointer; user-select: none; line-height: 18px;
}
.cell-status { gap: 6px; padding-top: 2px; }
.cost-warning { color: #d97706; font-weight: 600; }
.suggested-price { color: #ea580c; font-weight: 600; }
.sku-empty-bar {
  padding: 18px 12px; text-align: center; font-size: 13px; color: var(--text-3);
  border: 1px dashed var(--border); border-radius: 8px;
}
.cost-alert { margin-top: 10px; }

/* 3. 商品图片：左右并排双栏 */
.media-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr);
  gap: 12px;
  align-items: start;
}
.img-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.img-item {
  position: relative; width: 88px; height: 88px;
  border: 1px solid var(--border); border-radius: 8px;
  overflow: hidden; cursor: grab; user-select: none;
}
.img-item:active { cursor: grabbing; }
.img-item.dragging { opacity: 0.45; }
.img-item img { width: 100%; height: 100%; object-fit: cover; }
.img-badge {
  position: absolute; left: 0; top: 0;
  background: var(--primary); color: #fff;
  font-size: 10px; line-height: 1; padding: 3px 5px; border-radius: 0 0 6px 0;
}
.img-remove {
  position: absolute; top: 3px; right: 3px;
  width: 20px; height: 20px; padding: 0; border: none; border-radius: 50%;
  background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 13px; line-height: 1;
  display: flex; align-items: center; justify-content: center; cursor: pointer;
}
.img-remove:hover { background: rgba(220, 38, 38, 0.9); }
.img-add {
  width: 88px; height: 88px;
  border: 1px dashed var(--border); border-radius: 8px;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 2px; color: var(--text-3); font-size: 11px; cursor: pointer;
}
.img-add .plus { font-size: 22px; line-height: 1; }
.img-add:hover { border-color: var(--primary); color: var(--primary); }
.long-image-preview {
  max-height: 68vh; overflow-y: auto;
  border: 1px solid var(--border); border-radius: 8px; background: var(--bg-subtle);
}
.long-image-preview img { display: block; width: 100%; }

@media (max-width: 1180px) {
  .base-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .span-5, .span-4, .span-3 { grid-column: span 3; }
  .span-2 { grid-column: span 2; }
  .sku-thead { display: none; }
  .sku-tr { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; }
  .cell-specs { grid-column: 1 / -1; }
  .media-grid { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .base-grid { grid-template-columns: 1fr; }
  .span-5, .span-4, .span-3, .span-2 { grid-column: span 1; }
  .sku-tr { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
