import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { RouteLocationNormalized } from 'vue-router'

export interface TabItem {
  key: string
  label: string
  path: string
  closable: boolean
}

const MULTI_TAB_ROUTES = ['/order-center/create', '/order-center/counter']

export function getTabKey(route: Pick<RouteLocationNormalized, 'path' | 'fullPath'>): string {
  if (route.path === '/dashboard') return '/dashboard'
  if (MULTI_TAB_ROUTES.includes(route.path)) return route.fullPath
  return route.path
}

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<TabItem[]>([
    { key: '/dashboard', label: '数据看板', path: '/dashboard', closable: false },
  ])
  const activeKey = ref('/dashboard')

  function open(route: RouteLocationNormalized) {
    const basePath = route.path
    const path = route.fullPath
    const key = getTabKey(route)
    const label = String(route.meta?.title || route.name || '页面')
    if (key === '/dashboard') {
      activeKey.value = '/dashboard'
      return
    }
    if (MULTI_TAB_ROUTES.includes(basePath)) {
      const existing = tabs.value.find((t) => t.path === path)
      if (existing) {
        activeKey.value = existing.key
        return
      }
      tabs.value.push({ key, label, path, closable: true })
      activeKey.value = key
      return
    }
    // 同一路由的查询参数变化（筛选、保存提示等）复用原标签，不新开一个。
    const existing = tabs.value.find((t) => t.closable && t.path.split('?')[0] === basePath)
    if (existing) {
      existing.label = label
      existing.path = path
      activeKey.value = existing.key
      return
    }
    tabs.value.push({ key, label, path, closable: true })
    activeKey.value = key
  }

  function close(key: string) {
    const idx = tabs.value.findIndex((t) => t.key === key)
    if (idx < 0 || !tabs.value[idx].closable) return
    tabs.value.splice(idx, 1)
    if (activeKey.value === key) {
      const next = tabs.value[Math.min(idx, tabs.value.length - 1)]
      activeKey.value = next?.key || '/dashboard'
    }
  }

  function closeOthers(key: string) {
    tabs.value = tabs.value.filter((t) => !t.closable || t.key === key)
    if (!tabs.value.some((t) => t.key === activeKey.value)) {
      activeKey.value = tabs.value.some((t) => t.key === key) ? key : '/dashboard'
    }
  }

  function closeRight(key: string) {
    const idx = tabs.value.findIndex((t) => t.key === key)
    if (idx < 0) return
    tabs.value = tabs.value.filter((t, i) => i <= idx || !t.closable)
    if (!tabs.value.some((t) => t.key === activeKey.value)) {
      activeKey.value = key
    }
  }

  function closeAll() {
    tabs.value = tabs.value.filter((t) => !t.closable)
    if (!tabs.value.some((t) => t.key === activeKey.value)) {
      activeKey.value = tabs.value[0]?.key || '/dashboard'
    }
  }

  const cachedKeys = computed(() => tabs.value.map((t) => t.key))

  return { tabs, activeKey, cachedKeys, getTabKey, open, close, closeOthers, closeRight, closeAll }
})
