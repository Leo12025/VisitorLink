<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';

const route = useRoute();
const router = useRouter();
const entry = ref<any>(null);
const mode = ref<'employee' | 'admin'>('employee');
const phone = ref(localStorage.getItem('vl_phone') || '');
const password = ref('');
const err = ref('');
const msg = ref('');
const logged = ref(false);
const userName = ref('');
const userRole = ref(0);
const permissions = ref<string[]>([]);

const destinations = computed(() => {
  const list: { label: string; path: string }[] = [];
  if (permissions.value.includes('invite.approve')) list.push({ label: '审批待办', path: '/manage/approvals' });
  if (permissions.value.includes('pass.verify')) list.push({ label: '门岗核验终端', path: '/verify' });
  if (permissions.value.includes('invite.create') || permissions.value.includes('invite.proxy')) {
    list.push({ label: '发起邀约', path: '/invite' });
  }
  list.push({ label: '我的邀请 / 预约查询', path: '/visitor' });
  return list;
});

async function resolveEntry() {
  const scene = String(route.query.scene || '');
  if (!scene) { err.value = '缺少员工入口码 scene，请重新扫描固定邀约码'; return; }
  try {
    const r = await api.get(`/public/resolve-entry?scene=${encodeURIComponent(scene)}`);
    if (r.entryType !== 'invite') { err.value = '该二维码是访客入口，请扫描固定邀约码进入员工工作台'; return; }
    entry.value = r;
    localStorage.setItem('vl_tenantCode', r.tenant?.code || 'shiyan');
    localStorage.setItem('vl_tenantId', String(r.tenantId));
    localStorage.setItem('vl_sceneId', r.sceneId);
  } catch (e: any) { err.value = e.message; }
}

async function login() {
  err.value = ''; msg.value = '';
  if (!phone.value || !password.value) { err.value = '请输入手机号和密码'; return; }
  try {
    const endpoint = mode.value === 'employee' ? '/auth/employee-login' : '/auth/admin-login';
    const r: any = await api.post(endpoint, {
      tenantCode: entry.value?.tenant?.code || localStorage.getItem('vl_tenantCode'),
      phone: phone.value, password: password.value,
    });
    if (Number(r.tenantId) !== Number(entry.value?.tenantId)) { err.value = '账号不属于该二维码所属学校'; return; }
    localStorage.setItem('vl_token', r.token);
    localStorage.setItem('vl_phone', r.user.phone || phone.value);
    localStorage.setItem('vl_role', String(r.user.role));
    userName.value = r.user.name;
    userRole.value = r.user.role;
    permissions.value = await api.get('/admin/my-permissions');
    localStorage.setItem('vl_permissions', JSON.stringify(permissions.value));
    logged.value = true;
    msg.value = `已登录：${r.user.name}（角色 ${r.user.role}）`;
  } catch (e: any) { err.value = e.message; }
}

function go(path: string) { router.push(path); }
function logout() {
  localStorage.removeItem('vl_token');
  localStorage.removeItem('vl_role');
  localStorage.removeItem('vl_permissions');
  logged.value = false;
}

onMounted(resolveEntry);
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>{{ entry?.tenant?.name || '访客通' }} · 员工扫码入口</h2>
      <div v-if="err" class="msg err">{{ err }}</div>
      <template v-if="entry">
        <div class="row"><span class="k">入口</span><b>{{ entry.sceneId }}</b></div>
        <div v-if="entry.tenant?.welcomeText" class="msg">{{ entry.tenant.welcomeText }}</div>
        <div v-if="!logged" style="margin-top:16px">
          <div class="tabs" style="margin-bottom:12px">
            <a :class="{ on: mode === 'employee' }" @click="mode = 'employee'; err = ''; msg = ''">教职工</a>
            <a :class="{ on: mode === 'admin' }" @click="mode = 'admin'; err = ''; msg = ''">管理 / 门岗</a>
          </div>
          <label>手机号</label><input v-model="phone" placeholder="请输入校内人员手机号" />
          <label>密码</label><input v-model="password" type="password" placeholder="请输入密码" />
          <div style="margin-top:12px"><button class="block" @click="login">密码登录并进入</button></div>
          <p class="codebox" style="margin-top:10px">校内人员须使用密码登录，登录后可使用的功能由本校配置的权限点决定。</p>
          <div v-if="msg" class="msg ok">{{ msg }}</div>
        </div>
        <div v-else style="margin-top:16px">
          <div class="msg ok">已登录：{{ userName }}（角色 {{ userRole }}）</div>
          <div class="row"><span class="k">可用权限</span><span>{{ permissions.length ? permissions.join('、') : '默认权限' }}</span></div>
          <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
            <button v-for="d in destinations" :key="d.path" @click="go(d.path)">{{ d.label }}</button>
          </div>
          <div style="margin-top:16px"><button class="ghost block" @click="logout">退出登录</button></div>
        </div>
      </template>
      <div v-else-if="!err" class="msg">正在解析员工入口码...</div>
    </div>
  </div>
</template>
