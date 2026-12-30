<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import api from '../api';

const router = useRouter();
const route = useRoute();
const mode = ref<'visitor' | 'employee' | 'admin'>('visitor');
const tenantCode = ref(String(route.query.tenantCode || localStorage.getItem('vl_tenantCode') || 'shiyan'));
const phone = ref(localStorage.getItem('vl_phone') || '');
const password = ref('');
const code = ref('');
const demoCode = ref('');
const msg = ref('');
const err = ref('');
const token = ref(localStorage.getItem('vl_token') || '');
const role = ref(Number(localStorage.getItem('vl_role') || 0));
function readPermissions(): string[] {
  try { const v = JSON.parse(localStorage.getItem('vl_permissions') || '[]'); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
const permissions = ref<string[]>(readPermissions());
const logged = computed(() => !!token.value);

async function sendCode() {
  err.value = ''; msg.value = '';
  if (!phone.value) { err.value = '请输入手机号'; return; }
  try {
    const r = await api.post('/auth/visitor-code', { tenantCode: tenantCode.value, phone: phone.value });
    demoCode.value = r.demoCode || '';
    msg.value = demoCode.value ? `验证码已发送（演示码：${demoCode.value}）` : '验证码已发送，请查收短信';
  } catch (e: any) { err.value = e.message; }
}

async function login() {
  err.value = ''; msg.value = '';
  try {
    let r: any;
    if (mode.value === 'visitor') {
      r = await api.post('/auth/visitor-login', { tenantCode: tenantCode.value, phone: phone.value, code: code.value });
    } else if (mode.value === 'employee') {
      r = await api.post('/auth/employee-login', { tenantCode: tenantCode.value, phone: phone.value, password: password.value });
    } else {
      r = await api.post('/auth/admin-login', { tenantCode: tenantCode.value, phone: phone.value, password: password.value });
    }
    token.value = r.token;
    role.value = r.user.role;
    localStorage.setItem('vl_token', r.token);
    localStorage.setItem('vl_tenantCode', tenantCode.value);
    localStorage.setItem('vl_phone', r.user.phone || phone.value);
    localStorage.setItem('vl_role', String(r.user.role));
    if (Number(r.user.role) !== 2) {
      permissions.value = await api.get('/admin/my-permissions');
      localStorage.setItem('vl_permissions', JSON.stringify(permissions.value));
    } else {
      permissions.value = [];
      localStorage.removeItem('vl_permissions');
    }
    msg.value = `已登录：${r.user.name}（角色 ${r.user.role}）`;
  } catch (e: any) { err.value = e.message; }
}

function go(path: string) { router.push(path); }
function logout() {
  localStorage.removeItem('vl_token');
  localStorage.removeItem('vl_role');
  localStorage.removeItem('vl_permissions');
  permissions.value = [];
  token.value = '';
}
const canApprove = computed(() => permissions.value.length ? permissions.value.includes('invite.approve') : [3, 4].includes(role.value));
const canVerify = computed(() => permissions.value.length ? permissions.value.includes('pass.verify') : [3, 4].includes(role.value));
const canInvite = computed(() => permissions.value.length
  ? permissions.value.includes('invite.create') || permissions.value.includes('invite.proxy')
  : [1, 3].includes(role.value));
const isStaff = computed(() => canApprove.value || canVerify.value || canInvite.value);

onMounted(() => { if (route.query.tenantCode) tenantCode.value = String(route.query.tenantCode); });
</script>

<template>
  <div class="page">
    <div class="hero">
      <div class="brand">
        <img src="../assets/visitorlink-icon.svg" alt="访客通" />
        <span><b>访客通</b><small>VISITORLINK</small></span>
      </div>
      <p>一码通行 · 安心到访 ｜ H5 快速验证版（与小程序共用同一套 API）</p>
    </div>

    <div v-if="!logged" class="card">
      <h2>登录</h2>
      <div class="tabs" style="margin-bottom:12px">
        <a :class="{ on: mode === 'visitor' }" @click="mode = 'visitor'; err = ''; msg = ''">访客验证码</a>
        <a :class="{ on: mode === 'employee' }" @click="mode = 'employee'; err = ''; msg = ''">员工登录</a>
        <a :class="{ on: mode === 'admin' }" @click="mode = 'admin'; err = ''; msg = ''">管理/门岗登录</a>
      </div>
      <label>学校编码</label>
      <input v-model="tenantCode" placeholder="shiyan" />
      <label>手机号</label>
      <input v-model="phone" placeholder="请输入手机号" />
      <template v-if="mode === 'visitor'">
        <label>验证码</label>
        <div style="display:flex;gap:8px">
          <input v-model="code" placeholder="6 位验证码" />
          <button class="ghost" @click="sendCode">获取验证码</button>
        </div>
        <p class="codebox" style="margin-top:10px">访客使用手机号验证码登录，不接触校内人员账号；演示环境点击「获取验证码」会给出演示码。</p>
      </template>
      <template v-else>
        <label>密码</label>
        <input v-model="password" type="password" placeholder="请输入密码" />
        <p class="codebox" style="margin-top:10px">{{ mode === 'employee' ? '教职工仅可发起、查看、撤销本人邀约，审批/核验权限由管理员单独配置。' : '租户管理员 / 门岗使用密码登录；权限按本校配置生效。' }}</p>
      </template>
      <div style="margin-top:16px"><button class="block" @click="login">登录</button></div>
      <div v-if="msg" class="msg ok">{{ msg }}</div>
      <div v-if="err" class="msg err">{{ err }}</div>
    </div>

    <div v-else class="card">
      <h2>选择端（当前角色 {{ role }}）</h2>
      <div class="row"><span>访客端</span><button @click="go('/visitor')">查看邀请 / 自助登记 / 通行码</button></div>
      <div v-if="canInvite" class="row"><span>邀约端</span><button @click="go('/invite')">发起邀约并生成专属码</button></div>
      <div v-if="canApprove" class="row"><span>管理端</span><button @click="go('/manage/approvals')">审批待办</button></div>
      <div v-if="canVerify" class="row"><span>核验终端</span><button @click="go('/verify')">独立大屏核验页</button></div>
      <div style="margin-top:16px"><button class="ghost block" @click="logout">退出登录</button></div>
    </div>
  </div>
</template>
