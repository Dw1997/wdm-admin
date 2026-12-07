import { h } from 'vue'
import type { VNode, VNodeChild } from 'vue'
import { NButton, NSpace, type DialogApi, type DialogReactive } from 'naive-ui'

type ConfirmType = 'warning' | 'info' | 'success' | 'error'

interface ConfirmOptions {
  title: string
  content: string | (() => VNodeChild)
  /** 弹窗图标类型，默认 warning */
  type?: ConfirmType
  confirmText?: string
  cancelText?: string
  danger?: boolean
  /** 是否显示取消按钮，默认 true */
  showCancel?: boolean
  maskClosable?: boolean
  closeOnEsc?: boolean
  onConfirm: () => unknown
  /** 点击取消、关闭图标、遮罩或 Esc 关闭时触发 */
  onCancel?: () => unknown
}

/**
 * 二次确认弹窗。
 *
 * 不用 dialog.warning 的 onPositiveClick：当前 Naive UI 版本在
 * DialogEnvironment 里会把该回调和内部 handler 合并成数组，点击时报
 * "onPositiveClick is not a function"。这里用自定义 action 按钮直接销毁弹窗。
 */
export function confirmAction(dialog: DialogApi, options: ConfirmOptions): DialogReactive {
  let instance: DialogReactive | undefined
  let settled = false

  // 无论确认、取消还是关闭（图标/遮罩/Esc），只结算一次
  const settle = (confirmed: boolean) => {
    if (settled) return
    settled = true
    instance?.destroy()
    if (confirmed) void options.onConfirm()
    else void options.onCancel?.()
  }

  const buttons: VNode[] = []
  if (options.showCancel !== false) {
    buttons.push(
      h(NButton, { size: 'small', onClick: () => settle(false) }, { default: () => options.cancelText || '取消' }),
    )
  }
  buttons.push(
    h(
      NButton,
      {
        size: 'small',
        type: options.danger ? 'error' : 'primary',
        onClick: () => settle(true),
      },
      { default: () => options.confirmText || '确认' },
    ),
  )

  instance = dialog.create({
    type: options.type ?? 'warning',
    title: options.title,
    content: options.content,
    maskClosable: options.maskClosable ?? true,
    closeOnEsc: options.closeOnEsc ?? true,
    // 关闭（图标/遮罩/Esc）统一在离场后结算，避免 DialogEnvironment 把 onClose 合并成数组时报错
    onAfterLeave: () => settle(false),
    action: () => h(NSpace, { justify: 'end', size: 8, wrap: false }, { default: () => buttons }),
  })
  return instance
}
