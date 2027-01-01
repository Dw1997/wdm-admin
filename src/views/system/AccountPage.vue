<template>
  <div class="page-container">
    <div class="card-section">
      <div class="page-header">
        <h2 class="page-title">账户管理</h2>
        <div class="header-actions">
          <n-input v-model:value="keyword" placeholder="搜索用户名 / 姓名" clearable style="width: 220px" @keyup.enter="reload" />
          <n-button type="primary" @click="reload">查询</n-button>
          <n-button type="primary" @click="openCreate">新建账户</n-button>
        </div>
      </div>
      <n-alert type="info" :bordered="false" style="margin-bottom: 16px">销售请在销售管理 → 销售列表中新建和维护。账户通过角色获得权限；新建账户时设置初始密码，之后可在列表中重置密码。</n-alert>
      <n-data-table :columns="columns" :data="accounts" :loading="loading" :bordered="false" size="small" />
    </div>

    <n-modal v-model:show="editVisible" :title="form.id ? '编辑账户' : '新建账户'" preset="card" style="width: 520px">
      <n-form :model="form" label-placement="left" label-width="110">
        <n-form-item label="用户名"><n-input v-model:value="form.username" :disabled="!!form.id" placeholder="3-64 位" /></n-form-item>
        <n-form-item v-if="!form.id" label="初始密码"><n-input v-model:value="form.password" type="password" show-password-on="click" placeholder="至少 6 位" /></n-form-item>
        <n-form-item label="姓名"><n-input v-model:value="form.real_name" /></n-form-item>
        <n-form-item label="手机号"><n-input v-model:value="form.phone" placeholder="移动端登录手机号" /></n-form-item>
        <n-form-item label="角色" required>
          <n-select v-model:value="form.role_id" :options="roleOptions" placeholder="选择角色" />
        </n-form-item>
        <n-form-item label="启用"><n-switch v-model:value="form.is_active" /></n-form-item>
      </n-form>
      <template #footer>
        <n-button @click="editVisible = false">取消</n-button>
        <n-button type="primary" :loading="saving" @click="onSave">保存</n-button>
      </template>
    </n-modal>

    <n-modal v-model:show="passwordVisible" :title="`重置密码 · ${passwordAccount?.username || ''}`" preset="card" style="width: 460px">
      <n-form label-placement="left" label-width="110">
        <n-form-item v-if="isSelf" label="原密码" required><n-input v-model:value="oldPassword" type="password" show-password-on="click" /></n-form-item>
        <n-form-item label="新密码"><n-input v-model:value="newPassword" type="password" show-password-on="click" placeholder="至少 6 位" /></n-form-item>
        <n-form-item label="确认密码"><n-input v-model:value="confirmPassword" type="password" show-password-on="click" placeholder="再次输入新密码" /></n-form-item>
      </n-form>
      <template #footer>
        <n-button @click="passwordVisible = false">取消</n-button>
        <n-button type="primary" :loading="passwordSaving" @click="onPasswordSave">确认重置</n-button>
      </template>
    </n-modal>

    <PromoQrcodeModal
      v-model:show="qrVisible"
      :account-id="qrAccount?.id"
      :account-name="qrAccount ? (qrAccount.real_name || qrAccount.username) : ''"
      @loaded="onQrLoaded"
    />
  </div>
</template>

<script setup lang="ts">
import { h, ref, reactive, computed, onMounted } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useRouter } from 'vue-router'
import { NButton, NTag, useMessage, type DataTableColumns, type SelectOption } from 'naive-ui'
import { accountApi, roleApi } from '@/api'
import PromoQrcodeModal from '@/components/PromoQrcodeModal.vue'
import { actionBar, actionIcon } from '@/components/tableActions'
import { formatDate } from '@/utils/format'
import type { SystemAccount, RoleConfig, PromotionQrcode } from '@/types'

const message = useMessage()
const router = useRouter()
const auth = useAuthStore()
const accounts = ref<SystemAccount[]>([])
const roles = ref<RoleConfig[]>([])
const loading = ref(false)
const saving = ref(false)
const keyword = ref('')
const editVisible = ref(false)
const form = reactive<any>({ id: 0, username: '', password: '', real_name: '', phone: '', role_id: null, is_active: true })

const passwordVisible = ref(false)
const passwordSaving = ref(false)
const passwordAccount = ref<SystemAccount | null>(null)
const isSelf = computed(() => !!passwordAccount.value && passwordAccount.value.id === auth.user?.id)
const oldPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const qrVisible = ref(false)
const qrAccount = ref<SystemAccount | null>(null)
const phonePattern = /^1[3-9]\d{9}$/

function canPromote(r: SystemAccount) {
  return r.is_active && ['admin', 'sales'].includes(r.role_code)
    && roles.value.some(role => role.id === r.role_id && role.is_active)
}

function openQrcode(r: SystemAccount) {
  qrAccount.value = r
  qrVisible.value = true
}

function onQrLoaded(res: PromotionQrcode) {
  if (qrAccount.value && res.invite_code && !qrAccount.value.invite_code) {
    qrAccount.value.invite_code = res.invite_code
  }
}

const roleOptions = computed<SelectOption[]>(() => roles.value.filter((r) => r.code !== 'sales').map((r) => ({ label: `${r.name} (${r.code})`, value: r.id, disabled: !r.is_active })))

const columns = computed<DataTableColumns<SystemAccount>>(() => [
  { title: 'ID', key: 'id', width: 60 },
  { title: '用户名', key: 'username', width: 130 },
  { title: '姓名', key: 'real_name', width: 110, render: (r) => r.real_name || '—' },
  { title: '手机号', key: 'phone', width: 130, render: (r) => r.phone || '—' },
  { title: '角色', key: 'role_name', width: 140, render: (r) => h('div', [r.role_name, h('div', { style: 'font-size:12px;color:var(--text-3)' }, r.role_code)]) },
  { title: '平台', key: 'platforms', width: 155, render: (r) => r.platforms.map((platform) => platform === 'web' ? 'Web 管理端' : '移动端').join('、') },
  { title: '状态', key: 'is_active', width: 70, render: (r) => h(NTag, { size: 'small', type: r.is_active ? 'success' : 'error' }, { default: () => r.is_active ? '启用' : '禁用' }) },
  { title: '推广码', key: 'invite_code', width: 90, render: (r) => r.is_active ? (r.invite_code || '—') : '已失效' },
  { title: '最后登录', key: 'last_login_at', width: 150, render: (r) => r.last_login_at ? formatDate(r.last_login_at) : '—' },
  { title: '操作', key: 'actions', width: 150, render: (r) => r.role_code === 'sales'
    ? actionBar([
        canPromote(r) && actionIcon({ icon: 'qrcode', label: '推广码', onClick: () => openQrcode(r) }),
        h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => router.push('/sales/list') }, { default: () => '销售管理' }),
      ])
    : actionBar([
        canPromote(r) && actionIcon({ icon: 'qrcode', label: '推广码', onClick: () => openQrcode(r) }),
        actionIcon({ icon: 'edit', label: '编辑', onClick: () => openEdit(r) }),
        actionIcon({ icon: 'key', label: '重置密码', onClick: () => openPassword(r) }),
        actionIcon({ icon: 'delete', label: '删除', confirm: '确认删除该账户?', onClick: () => onDelete(r) }),
      ]) },
])

async function reload() {
  loading.value = true
  try { accounts.value = await accountApi.list(keyword.value || undefined) } finally { loading.value = false }
}

async function loadRoles() {
  roles.value = await roleApi.list()
}

function openCreate() {
  Object.assign(form, { id: 0, username: '', password: '', real_name: '', phone: '', role_id: null, is_active: true })
  editVisible.value = true
}

function openEdit(r: SystemAccount) {
  Object.assign(form, { id: r.id, username: r.username, password: '', real_name: r.real_name || '', phone: r.phone || '', role_id: r.role_id, is_active: r.is_active })
  editVisible.value = true
}

async function onSave() {
  const username = (form.username || '').trim()
  const realName = (form.real_name || '').trim()
  const phone = (form.phone || '').trim()
  if (!username) {
    message.warning('请填写用户名')
    return
  }
  if (!form.id && (username.length < 3 || username.length > 64)) {
    message.warning('用户名长度须为 3–64 位')
    return
  }
  if (!form.id && (!form.password || form.password.length < 6 || form.password.length > 128)) {
    message.warning('初始密码长度须为 6–128 位')
    return
  }
  if (realName.length > 50) {
    message.warning('姓名最多 50 个字符')
    return
  }
  if (phone && !phonePattern.test(phone)) {
    message.warning('请填写正确的 11 位手机号')
    return
  }
  if (!form.role_id) {
    message.warning('请选择角色')
    return
  }
  saving.value = true
  try {
    if (form.id) {
      await accountApi.update(form.id, { real_name: realName || null, phone: phone || null, role_id: form.role_id, is_active: form.is_active })
      message.success('已更新')
    } else {
      await accountApi.create({ username, password: form.password, real_name: realName || null, phone: phone || null, role_id: form.role_id, is_active: form.is_active })
      message.success('已创建')
    }
    editVisible.value = false
    reload()
  } finally { saving.value = false }
}

async function onDelete(r: SystemAccount) {
  await accountApi.remove(r.id)
  message.success('已删除')
  reload()
}

function openPassword(r: SystemAccount) {
  passwordAccount.value = r
  oldPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  passwordVisible.value = true
}

async function onPasswordSave() {
  if (!passwordAccount.value) return
  if (!auth.user) return message.warning('请等待当前账户信息加载完成')
  if (isSelf.value && (oldPassword.value.length < 6 || oldPassword.value.length > 128)) {
    return message.warning('请输入原密码（6–128 位）')
  }
  if (newPassword.value.length < 6 || newPassword.value.length > 128) {
    message.warning('新密码长度须为 6–128 位')
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    message.warning('两次输入的密码不一致')
    return
  }
  passwordSaving.value = true
  try {
    await accountApi.updatePassword(passwordAccount.value.id, newPassword.value, isSelf.value ? oldPassword.value : undefined)
    message.success('密码已重置')
    passwordVisible.value = false
  } finally { passwordSaving.value = false }
}

onMounted(() => { reload(); loadRoles() })
</script>

<style scoped>
.header-actions { display: flex; align-items: center; gap: 8px; }
</style>
