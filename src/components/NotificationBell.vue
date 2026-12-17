<template>
  <n-popover
    v-model:show="popoverShow"
    trigger="click"
    placement="bottom-end"
    style="width: 360px; padding: 0"
    @update:show="onPopoverShow"
  >
    <template #trigger>
      <n-badge :value="unreadCount" :max="99" :show="unreadCount > 0" :offset="[-4, 4]">
        <n-button quaternary circle title="消息通知">
          <template #icon><n-icon :component="Bell" /></template>
        </n-button>
      </n-badge>
    </template>

    <div class="notify-panel">
      <div class="notify-head">
        <div class="notify-head-left">
          <span class="notify-title">消息通知</span>
          <n-radio-group :value="tab" size="small" @update:value="onTabChange">
            <n-radio-button value="unread">未读</n-radio-button>
            <n-radio-button value="all">全部</n-radio-button>
          </n-radio-group>
        </div>
        <n-button
          text
          type="primary"
          size="small"
          :disabled="unreadCount === 0"
          :loading="markingAll"
          @click="onMarkAllRead"
        >
          全部已读
        </n-button>
      </div>

      <div class="notify-list">
        <n-spin :show="listLoading" size="small">
          <n-empty
            v-if="!listLoading && messages.length === 0"
            description="暂无消息"
            size="small"
            style="padding: 28px 0"
          />
          <div
            v-for="msg in messages"
            :key="msg.id"
            class="notify-item"
            :class="{ unread: !msg.read }"
            @click="openMessage(msg)"
          >
            <span v-if="!msg.read" class="unread-dot" />
            <div class="notify-item-body">
              <div class="notify-item-title">{{ msg.title }}</div>
              <div class="notify-item-content">{{ msg.content }}</div>
              <div class="notify-item-time">{{ msg.created_at }}</div>
            </div>
          </div>
        </n-spin>
      </div>
    </div>
  </n-popover>
</template>

<script setup lang="ts">
import { h, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, useNotification } from 'naive-ui'
import { Bell } from '@vicons/tabler'
import { messageApi } from '@/api'
import { resolveMessageLink } from '@/utils/messageLink'
import type { MessageItem } from '@/types'

const POLL_INTERVAL_MS = 30_000
const NOTIFY_LEVELS = new Set(['info', 'success', 'warning', 'error'])

const router = useRouter()
const notification = useNotification()

const unreadCount = ref(0)
const popoverShow = ref(false)
const tab = ref<'unread' | 'all'>('unread')
const messages = ref<MessageItem[]>([])
const listLoading = ref(false)
const markingAll = ref(false)

let initialized = false
let lastSeenId = 0
let polling = false
let timer: ReturnType<typeof setInterval> | null = null

function notifyLevel(level: string): 'info' | 'success' | 'warning' | 'error' {
  return NOTIFY_LEVELS.has(level) ? (level as 'info' | 'success' | 'warning' | 'error') : 'info'
}

function showNotification(msg: MessageItem) {
  const target = resolveMessageLink(msg.link, msg.type)
  let handle: ReturnType<typeof notification.create> | undefined
  handle = notification.create({
    type: notifyLevel(msg.level),
    title: msg.title,
    content: msg.content,
    meta: msg.created_at,
    duration: 8000,
    keepAliveOnHover: true,
    action: target
      ? () =>
          h(
            NButton,
            {
              text: true,
              type: 'primary',
              size: 'small',
              onClick: () => {
                handle?.destroy()
                void openMessage(msg)
              },
            },
            { default: () => '立即查看' },
          )
      : undefined,
  })
}

async function poll() {
  if (polling || document.hidden) return
  polling = true
  try {
    const countRes = await messageApi.unreadCount()
    unreadCount.value = countRes.count
    const list = await messageApi.list({ unread_only: true, page: 1, page_size: 20 })
    const maxId = list.reduce((max, item) => Math.max(max, item.id), 0)
    if (!initialized) {
      initialized = true
      lastSeenId = maxId
      return
    }
    const fresh = list
      .filter((item) => item.id > lastSeenId)
      .sort((a, b) => a.id - b.id)
      .slice(-3)
    lastSeenId = Math.max(lastSeenId, maxId)
    for (const msg of fresh) showNotification(msg)
  } catch {
    // 静默失败，等待下次轮询
  } finally {
    polling = false
  }
}

function onVisibilityChange() {
  if (!document.hidden) void poll()
}

async function loadList() {
  listLoading.value = true
  try {
    messages.value = await messageApi.list({
      unread_only: tab.value === 'unread',
      page: 1,
      page_size: 30,
    })
  } catch {
    messages.value = []
  } finally {
    listLoading.value = false
  }
}

function onPopoverShow(show: boolean) {
  if (show) void loadList()
}

function onTabChange(value: string | number) {
  tab.value = value === 'all' ? 'all' : 'unread'
  void loadList()
}

async function onMarkAllRead() {
  if (unreadCount.value === 0 || markingAll.value) return
  markingAll.value = true
  try {
    await messageApi.markAllRead()
    unreadCount.value = 0
    if (tab.value === 'unread') {
      messages.value = []
    } else {
      messages.value = messages.value.map((msg) => ({ ...msg, read: true }))
    }
  } finally {
    markingAll.value = false
  }
}

async function openMessage(msg: MessageItem) {
  if (!msg.read) {
    try {
      await messageApi.markRead(msg.id)
      msg.read = true
      unreadCount.value = Math.max(0, unreadCount.value - 1)
      if (tab.value === 'unread') {
        messages.value = messages.value.filter((item) => item.id !== msg.id)
      }
    } catch {
      // 标记失败不阻断跳转
    }
  }
  const target = resolveMessageLink(msg.link, msg.type)
  if (target) {
    popoverShow.value = false
    router.push(target)
  }
}

onMounted(() => {
  void poll()
  timer = setInterval(() => void poll(), POLL_INTERVAL_MS)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<style scoped>
.notify-panel {
  background: var(--bg-card);
  color: var(--text-1);
  border-radius: inherit;
  overflow: hidden;
}
.notify-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
}
.notify-head-left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.notify-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}
.notify-list {
  max-height: 400px;
  overflow-y: auto;
  padding: 4px 0;
}
.notify-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.notify-item:hover {
  background: var(--bg-hover);
}
.notify-item.unread {
  background: var(--info-soft);
}
.notify-item.unread:hover {
  background: var(--bg-hover);
}
.unread-dot {
  width: 6px;
  height: 6px;
  margin-top: 6px;
  border-radius: 50%;
  background: #3b82f6;
  flex-shrink: 0;
}
.notify-item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.notify-item-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notify-item-content {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.notify-item-time {
  font-size: 11px;
  color: var(--text-3);
}
</style>
