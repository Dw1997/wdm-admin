// 客户欠款收款单 2x 高清 Canvas 渲染：输出适合微信发送的手机可读账单图片。
// 只包含客户可见的欠款与账单信息，严禁包含成本价、供应商与利润字段。
import type { Bill, BillsResponse } from '@/types'
import { formatDate } from '@/utils/format'
import { rmbUpper } from '@/views/orders/printTemplates'

export { copyCanvasImage, downloadCanvasImage } from '@/utils/orderReceiptImage'

export interface PaymentSlipOptions {
  shopName?: string
  shopPhone?: string
  qrCodeSrc?: string
  qrCodeCaption?: string
  showQrCode?: boolean
  overdueOnly?: boolean
  remark?: string
  generatedAt?: string
}

const PAGE_W = 760
const PAD_X = 28
const CONTENT_W = PAGE_W - PAD_X * 2
const FONT = '"PingFang SC", "Microsoft YaHei", sans-serif'
const SCALE = 2

const fmt2 = (v: number | string | null | undefined) => Number(v || 0).toFixed(2)

const imageCache = new Map<string, HTMLImageElement>()

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  const hit = imageCache.get(src)
  if (hit && hit.complete) return Promise.resolve(hit)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      imageCache.set(src, img)
      resolve(img)
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function drawText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: CanvasTextAlign = 'left',
): void {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.fillText(value, x, y)
}

function fitText(ctx: CanvasRenderingContext2D, value: string, maxW: number, font: string): string {
  ctx.font = font
  let s = String(value)
  if (ctx.measureText(s).width <= maxW) return s
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
  return `${s}…`
}

function wrapParagraphs(ctx: CanvasRenderingContext2D, raw: string, maxW: number, font: string): string[] {
  ctx.font = font
  const lines: string[] = []
  for (const para of raw.split('\n')) {
    if (!para) {
      lines.push('')
      continue
    }
    if (ctx.measureText(para).width <= maxW) {
      lines.push(para)
      continue
    }
    let buf = ''
    for (const ch of para) {
      if (buf && ctx.measureText(buf + ch).width > maxW) {
        lines.push(buf)
        buf = ch
      } else {
        buf += ch
      }
    }
    if (buf) lines.push(buf)
  }
  return lines
}

function localToday(): string {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

const dateText = (s: string | null | undefined) => (s ? formatDate(s, 'YYYY-MM-DD') : '—')

const paidOf = (b: Bill) =>
  Number(b.paid_amount || 0) + Number(b.discount_amount || 0) + Number(b.return_settled_amount || 0) + Number(b.vendor_offset_amount || 0)

export function slipAmount(data: BillsResponse, overdueOnly: boolean) {
  const balance = Math.max(0, Number(data.summary.balance))
  return overdueOnly ? Math.min(balance, Number(data.summary.overdue_amount)) : balance
}

export async function drawPaymentSlipCanvasAsync(
  data: BillsResponse,
  options?: PaymentSlipOptions,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const summary = data.summary
  const allBills = data.bills || []
  const overdueOnly = Boolean(options?.overdueOnly)
  const filteredBills = overdueOnly
    ? allBills.filter((b) => Number(b.overdue_days || 0) > 0)
    : allBills

  const billsPendingTotal = filteredBills.reduce((s, b) => s + Number(b.pending_amount || 0), 0)
  const balanceNum = Number(summary.balance || 0)
  const overdueNum = Number(summary.overdue_amount || 0)
  const returnCreditNum = Number(summary.return_credit_amount || 0)
  const prepayNum = Number(summary.prepay_available || 0)
  const maxOverdueDays =
    Number(summary.max_overdue_days || 0) ||
    filteredBills.reduce((m, b) => Math.max(m, Number(b.overdue_days || 0)), 0)

  const mainAmount = slipAmount(data, overdueOnly)
  const mainLabel = mainAmount <= 0 ? '本次无需付款' : overdueOnly ? '本次催收金额（仅逾期）' : '当前应收欠款'
  const parts: string[] = []
  if (balanceNum < 0) parts.push(`预收余额 ¥${fmt2(-balanceNum)}`)
  if (returnCreditNum > 0) parts.push(`退货挂账待抵 ¥${fmt2(returnCreditNum)}`)
  if (prepayNum > 0) parts.push(`可用预收 ¥${fmt2(prepayNum)}`)
  if (billsPendingTotal > mainAmount) parts.push('待核销合计含已冲减往来的款项')
  const summaryNote = parts.join(' · ')

  const qrSrc = options?.qrCodeSrc?.trim() || ''
  const qrImg = mainAmount > 0 && options?.showQrCode && qrSrc ? await loadImage(qrSrc) : null
  const showQrBlock = Boolean(options?.showQrCode && qrSrc && qrImg)

  const upperFont = `13px ${FONT}`
  const upperLines = wrapParagraphs(ctx, `人民币（大写）：${rmbUpper(mainAmount)}`, 400, upperFont)
  const noteFont = `13px ${FONT}`
  const noteLines = summaryNote ? wrapParagraphs(ctx, summaryNote, CONTENT_W - 44, noteFont) : []

  // ---- 布局计算（先测量，再创建画布，保证高度随内容自适应） ----
  const titleBase = 48
  const subtitleBase = 73
  const dateBase = 95
  const headerDividerY = 110
  const customerTop = 126
  const CUSTOMER_H = 74
  const customerBottom = customerTop + CUSTOMER_H
  const summaryTop = customerBottom + 14

  const S_LABEL_BASE = 32
  const S_AMOUNT_BASE = 84
  const S_UPPER_BASE = 114
  const S_UPPER_LINE_H = 19
  const R1_BASE = 34
  const R2_BASE = 63
  const R3_BASE = 88
  const leftBottomRel = Math.max(
    S_AMOUNT_BASE + 8,
    S_UPPER_BASE + Math.max(0, upperLines.length - 1) * S_UPPER_LINE_H,
  )
  const rightBottomRel = overdueNum > 0 ? R3_BASE + 4 : R2_BASE + 4
  const bodyBottomRel = Math.max(leftBottomRel, rightBottomRel)
  let noteDividerRel = 0
  let noteBaseRel = 0
  let summaryH: number
  if (noteLines.length > 0) {
    noteDividerRel = bodyBottomRel + 16
    noteBaseRel = noteDividerRel + 22
    summaryH = noteBaseRel + (noteLines.length - 1) * S_UPPER_LINE_H + 18
  } else {
    summaryH = bodyBottomRel + 22
  }
  const summaryBottom = summaryTop + summaryH

  const sectionTitleTop = summaryBottom + 20
  const tableTop = sectionTitleTop + 26

  const cols: { label: string; w: number; align: CanvasTextAlign }[] = [
    { label: '序号', w: 46, align: 'center' },
    { label: '单号', w: 138, align: 'left' },
    { label: '送达日期', w: 100, align: 'center' },
    { label: '到期日/状态', w: 112, align: 'center' },
    { label: '实送金额', w: 106, align: 'right' },
    { label: '已付/抵扣', w: 104, align: 'right' },
    { label: '待核销', w: 98, align: 'right' },
  ]
  const colX: number[] = [PAD_X]
  for (const c of cols) colX.push(colX[colX.length - 1] + c.w)
  const HEAD_H = 38
  const ROW_H = 36
  const EMPTY_ROW_H = 64
  const SUM_ROW_H = 40
  const rowsAreaH = filteredBills.length > 0 ? filteredBills.length * ROW_H : EMPTY_ROW_H
  const summaryRowTop = tableTop + HEAD_H + rowsAreaH
  const tableBottom = summaryRowTop + SUM_ROW_H

  const deliveredTotal = filteredBills.reduce((s, b) => s + Number(b.delivered_amount || 0), 0)
  const paidTotal = filteredBills.reduce((s, b) => s + paidOf(b), 0)

  const QR_CARD_W = 148
  const QR_CARD_H = 164
  const QR_BOX = 116
  const BOTTOM_GAP = 24
  const bottomTop = tableBottom + 22
  const leftW = showQrBlock ? CONTENT_W - QR_CARD_W - BOTTOM_GAP : CONTENT_W

  const remarkRaw = options?.remark?.trim() || ''
  const phoneRaw = options?.shopPhone?.trim() || ''
  const bodyFont = `13px ${FONT}`
  const bodyBoldFont = `600 13px ${FONT}`
  const hintFont = `12px ${FONT}`
  const remarkLines = remarkRaw ? wrapParagraphs(ctx, `备注：${remarkRaw}`, leftW, bodyFont) : []
  const hintLines = wrapParagraphs(ctx, '请核对以上账单明细，如有疑问请随时联系我们。', leftW, hintFont)

  let ly = bottomTop
  let remarkBaseFirst = 0
  if (remarkLines.length > 0) {
    remarkBaseFirst = ly + 15
    ly += remarkLines.length * 21 + 4
  }
  let phoneBase = 0
  if (phoneRaw) {
    phoneBase = ly + 15
    ly += 21
  }
  if (remarkLines.length > 0 || phoneRaw) ly += 14
  const hintBaseFirst = ly + 13
  ly += hintLines.length * 18
  const leftH = ly - bottomTop
  const bottomH = Math.max(leftH, showQrBlock ? QR_CARD_H : 0)
  const pageH = Math.ceil(bottomTop + bottomH + 28)

  // ---- 开始绘制 ----
  canvas.width = PAGE_W * SCALE
  canvas.height = pageH * SCALE
  ctx.scale(SCALE, SCALE)
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, pageH)

  // 顶部抬头
  ctx.fillStyle = '#1e293b'
  ctx.fillRect(0, 0, PAGE_W, 6)

  const shopName = options?.shopName?.trim() || '味都美副食'
  const titleFont = `700 26px ${FONT}`
  drawText(ctx, fitText(ctx, shopName, CONTENT_W, titleFont), PAGE_W / 2, titleBase, titleFont, '#0f172a', 'center')
  const subFont = `600 15px ${FONT}`
  drawText(
    ctx,
    mainAmount <= 0 ? '客户账单明细' : overdueOnly ? '客户逾期欠款收款单' : '客户欠款收款单',
    PAGE_W / 2,
    subtitleBase,
    subFont,
    '#475569',
    'center',
  )
  const generatedAt = options?.generatedAt?.trim()
    ? formatDate(options.generatedAt.trim(), 'YYYY-MM-DD')
    : localToday()
  drawText(ctx, `生成日期：${generatedAt}`, PAGE_W / 2, dateBase, `13px ${FONT}`, '#64748b', 'center')

  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(PAD_X, headerDividerY)
  ctx.lineTo(PAGE_W - PAD_X, headerDividerY)
  ctx.stroke()

  // 客户信息栏
  roundedRect(ctx, PAD_X, customerTop, CONTENT_W, CUSTOMER_H, 10)
  ctx.fillStyle = '#f8fafc'
  ctx.fill()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 1
  ctx.stroke()

  const infoLabelFont = `12px ${FONT}`
  const infoValueFont = `600 16px ${FONT}`
  const infoFields: { label: string; value: string; x: number; w: number }[] = [
    { label: '客户名称', value: summary.name || '—', x: 48, w: 286 },
    { label: '账期', value: summary.term_label || '—', x: 360, w: 164 },
    { label: '归属销售', value: summary.sales_name || '店家', x: 550, w: 162 },
  ]
  for (const f of infoFields) {
    drawText(ctx, f.label, f.x, customerTop + 27, infoLabelFont, '#64748b', 'left')
    drawText(ctx, fitText(ctx, f.value, f.w, infoValueFont), f.x, customerTop + 54, infoValueFont, '#0f172a', 'left')
  }
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 1
  for (const dx of [346, 536]) {
    ctx.beginPath()
    ctx.moveTo(dx, customerTop + 16)
    ctx.lineTo(dx, customerTop + 58)
    ctx.stroke()
  }

  // 欠款汇总卡片
  const summaryGrad = ctx.createLinearGradient(PAD_X, summaryTop, PAD_X + CONTENT_W, summaryTop + summaryH)
  summaryGrad.addColorStop(0, '#eff6ff')
  summaryGrad.addColorStop(1, '#f8fafc')
  roundedRect(ctx, PAD_X, summaryTop, CONTENT_W, summaryH, 12)
  ctx.fillStyle = summaryGrad
  ctx.fill()
  ctx.strokeStyle = '#bfdbfe'
  ctx.lineWidth = 1
  ctx.stroke()

  const sumPadX = 22
  const contentLeft = PAD_X + sumPadX
  const contentRight = PAD_X + CONTENT_W - sumPadX
  drawText(ctx, mainLabel, contentLeft, summaryTop + S_LABEL_BASE, `600 14px ${FONT}`, '#475569', 'left')
  const amountFont = `700 42px ${FONT}`
  drawText(
    ctx,
    fitText(ctx, `¥${fmt2(mainAmount)}`, 400, amountFont),
    contentLeft,
    summaryTop + S_AMOUNT_BASE,
    amountFont,
    '#0f172a',
    'left',
  )
  upperLines.forEach((line, idx) => {
    drawText(ctx, line, contentLeft, summaryTop + S_UPPER_BASE + idx * S_UPPER_LINE_H, upperFont, '#475569', 'left')
  })

  drawText(
    ctx,
    `未结清账单 ${filteredBills.length} 笔`,
    contentRight,
    summaryTop + R1_BASE,
    `600 14px ${FONT}`,
    '#334155',
    'right',
  )
  if (overdueNum > 0) {
    drawText(ctx, `逾期待核销 ¥${fmt2(overdueNum)}`, contentRight, summaryTop + R2_BASE, `700 15px ${FONT}`, '#dc2626', 'right')
    drawText(ctx, `最长逾期 ${maxOverdueDays} 天`, contentRight, summaryTop + R3_BASE, `600 13px ${FONT}`, '#dc2626', 'right')
  } else {
    drawText(ctx, '无逾期', contentRight, summaryTop + R2_BASE, `13px ${FONT}`, '#94a3b8', 'right')
  }

  if (noteLines.length > 0) {
    ctx.strokeStyle = '#bfdbfe'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(contentLeft, summaryTop + noteDividerRel)
    ctx.lineTo(contentRight, summaryTop + noteDividerRel)
    ctx.stroke()
    noteLines.forEach((line, idx) => {
      drawText(ctx, line, contentLeft, summaryTop + noteBaseRel + idx * S_UPPER_LINE_H, noteFont, '#475569', 'left')
    })
  }

  // 未结清账单明细表
  ctx.fillStyle = '#1e293b'
  roundedRect(ctx, PAD_X, sectionTitleTop, 4, 16, 2)
  ctx.fill()
  drawText(ctx, '未结清账单明细', PAD_X + 12, sectionTitleTop + 13, `700 15px ${FONT}`, '#0f172a', 'left')

  const tableX = PAD_X
  const tableW = CONTENT_W
  ctx.fillStyle = '#f1f5f9'
  ctx.fillRect(tableX, tableTop, tableW, HEAD_H)
  ctx.fillRect(tableX, summaryRowTop, tableW, SUM_ROW_H)
  for (let i = 0; i < filteredBills.length; i += 1) {
    if (i % 2 === 1) {
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(tableX, tableTop + HEAD_H + i * ROW_H, tableW, ROW_H)
    }
  }

  const hLine = (y: number, color: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(tableX, y)
    ctx.lineTo(tableX + tableW, y)
    ctx.stroke()
  }
  const vLine = (x: number, y1: number, y2: number, color: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, y1)
    ctx.lineTo(x, y2)
    ctx.stroke()
  }

  hLine(tableTop + HEAD_H, '#cbd5e1')
  for (let i = 0; i < filteredBills.length - 1; i += 1) {
    hLine(tableTop + HEAD_H + (i + 1) * ROW_H, '#e2e8f0')
  }
  hLine(summaryRowTop, '#cbd5e1')
  for (let i = 1; i < cols.length; i += 1) {
    vLine(colX[i], tableTop, summaryRowTop, '#e2e8f0')
  }
  for (const i of [4, 5, 6]) {
    vLine(colX[i], summaryRowTop, tableBottom, '#e2e8f0')
  }
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 1
  ctx.strokeRect(tableX, tableTop, tableW, tableBottom - tableTop)

  const headFont = `600 13px ${FONT}`
  const headBase = tableTop + HEAD_H / 2 + 5
  const cellX = (col: { align: CanvasTextAlign }, i: number) =>
    col.align === 'center'
      ? (colX[i] + colX[i + 1]) / 2
      : col.align === 'right'
        ? colX[i + 1] - 8
        : colX[i] + 8
  cols.forEach((col, i) => {
    const maxW = Math.max(12, col.w - (col.align === 'center' ? 8 : 16))
    drawText(ctx, fitText(ctx, col.label, maxW, headFont), cellX(col, i), headBase, headFont, '#334155', col.align)
  })

  const rowFont = `13px ${FONT}`
  const rowMediumFont = `600 13px ${FONT}`
  const rowBoldFont = `700 13px ${FONT}`
  for (let i = 0; i < filteredBills.length; i += 1) {
    const bill = filteredBills[i]
    const rowTop = tableTop + HEAD_H + i * ROW_H
    const base = rowTop + ROW_H / 2 + 5
    const overdueDays = Number(bill.overdue_days || 0)
    const paid = paidOf(bill)
    const cells: { text: string; font: string; color: string }[] = [
      { text: String(i + 1), font: rowFont, color: '#475569' },
      { text: bill.order_no || '—', font: rowFont, color: '#1e293b' },
      { text: dateText(bill.delivered_at), font: rowFont, color: '#475569' },
      {
        text: overdueDays > 0 ? `逾期 ${overdueDays} 天` : dateText(bill.due_date),
        font: overdueDays > 0 ? rowMediumFont : rowFont,
        color: overdueDays > 0 ? '#dc2626' : '#475569',
      },
      { text: fmt2(bill.delivered_amount), font: rowFont, color: '#1e293b' },
      { text: paid > 0 ? fmt2(paid) : '—', font: rowFont, color: paid > 0 ? '#1e293b' : '#94a3b8' },
      { text: fmt2(bill.pending_amount), font: rowBoldFont, color: '#0f172a' },
    ]
    cells.forEach((cell, ci) => {
      const col = cols[ci]
      const maxW = Math.max(16, col.w - (col.align === 'center' ? 8 : 16))
      drawText(ctx, fitText(ctx, cell.text, maxW, cell.font), cellX(col, ci), base, cell.font, cell.color, col.align)
    })
  }

  if (filteredBills.length === 0) {
    const emptyBase = tableTop + HEAD_H + EMPTY_ROW_H / 2 + 5
    drawText(
      ctx,
      overdueOnly ? '当前无逾期账单' : '当前无未结清账单',
      tableX + tableW / 2,
      emptyBase,
      `14px ${FONT}`,
      '#94a3b8',
      'center',
    )
  }

  const totalBase = summaryRowTop + SUM_ROW_H / 2 + 5
  drawText(ctx, `合计（${filteredBills.length} 笔）`, tableX + 12, totalBase, `600 13px ${FONT}`, '#0f172a', 'left')
  drawText(ctx, fmt2(deliveredTotal), colX[5] - 8, totalBase, `600 13px ${FONT}`, '#0f172a', 'right')
  drawText(ctx, fmt2(paidTotal), colX[6] - 8, totalBase, `600 13px ${FONT}`, '#0f172a', 'right')
  drawText(ctx, fmt2(billsPendingTotal), colX[7] - 8, totalBase, `700 14px ${FONT}`, '#0f172a', 'right')

  // 底部：备注 / 联系电话 / 提示 + 收款码
  remarkLines.forEach((line, idx) => {
    drawText(ctx, line, PAD_X, remarkBaseFirst + idx * 21, bodyFont, '#334155', 'left')
  })
  if (phoneRaw) {
    drawText(
      ctx,
      fitText(ctx, `联系电话：${phoneRaw}`, leftW, bodyBoldFont),
      PAD_X,
      phoneBase,
      bodyBoldFont,
      '#0f172a',
      'left',
    )
  }
  hintLines.forEach((line, idx) => {
    drawText(ctx, line, PAD_X, hintBaseFirst + idx * 18, hintFont, '#94a3b8', 'left')
  })

  if (showQrBlock && qrImg) {
    const qrCaption = options?.qrCodeCaption?.trim() || '扫码付款'
    const qrCardX = PAD_X + CONTENT_W - QR_CARD_W
    const qrCardY = bottomTop
    roundedRect(ctx, qrCardX, qrCardY, QR_CARD_W, QR_CARD_H, 10)
    ctx.fillStyle = '#f8fafc'
    ctx.fill()
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 1
    ctx.stroke()

    const boxX = qrCardX + (QR_CARD_W - QR_BOX) / 2
    const boxY = qrCardY + 14
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(boxX, boxY, QR_BOX, QR_BOX)
    const nw = qrImg.naturalWidth
    const nh = qrImg.naturalHeight
    if (nw > 0 && nh > 0) {
      const ratio = Math.min(QR_BOX / nw, QR_BOX / nh)
      const dw = nw * ratio
      const dh = nh * ratio
      ctx.drawImage(qrImg, boxX + (QR_BOX - dw) / 2, boxY + (QR_BOX - dh) / 2, dw, dh)
    }
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 1
    ctx.strokeRect(boxX, boxY, QR_BOX, QR_BOX)

    const capFont = `13px ${FONT}`
    drawText(
      ctx,
      fitText(ctx, qrCaption, QR_CARD_W - 20, capFont),
      qrCardX + QR_CARD_W / 2,
      boxY + QR_BOX + 21,
      capFont,
      '#475569',
      'center',
    )
  }

  return canvas
}
