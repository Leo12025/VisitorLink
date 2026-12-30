<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';

const route = useRoute();
const router = useRouter();
const entry = ref<any>(null);
const phone = ref(localStorage.getItem('vl_phone') || '');
const code = ref('');
const demoCode = ref('');
const err = ref('');
const msg = ref('');
const logged = ref(!!localStorage.getItem('vl_token'));

async function resolveEntry() {
  const scene = String(route.query.scene || '');
  if (!scene) { err.value = '缺少入口码 scene，请重新扫描静态二维码'; return; }
  try {
    const r = await api.get(`/public/resolve-entry?scene=${encodeURIComponent(scene)}`);
    if (r.entryType !== 'visitor') { err.value = '该二维码是员工入口，请扫描访客入口码进行预约登记'; return; }
    entry.value = r;
    localStorage.setItem('vl_tenantCode', r.tenant?.code || 'shiyan');
    localStorage.setItem('vl_tenantId', String(r.tenantId));
    localStorage.setItem('vl_sceneId', r.sceneId);
    if (r.tenant?.code) phone.value = phone.value || '';
  } catch (e: any) { err.value = e.message; }
}

async function sendCode() {
  err.value = ''; msg.value = '';
  if (!/^\S{4,}$/.test(phone.value)) { err.value = '请输入手机号'; return; }
  try {
    const r = await api.post('/auth/visitor-code', { tenantCode: entry.value?.tenant?.code || localStorage.getItem('vl_tenantCode'), phone: phone.value });
    demoCode.value = r.demoCode || '';
    msg.value = demoCode.value ? `验证码已发送（演示码：${demoCode.value}）` : '验证码已发送，请查收短信';
  } catch (e: any) { err.value = e.message; }
}

async function visitorLogin() {
  err.value = ''; msg.value = '';
  try {
    const r = await api.post('/auth/visitor-login', {
      tenantCode: entry.value?.tenant?.code || localStorage.getItem('vl_tenantCode'),
      phone: phone.value, code: code.value,
    });
    localStorage.setItem('vl_token', r.token);
    localStorage.setItem('vl_phone', phone.value);
    localStorage.setItem('vl_role', String(r.user.role));
    logged.value = true;
    msg.value = '登录成功，可发起预约或查询预约';
  } catch (e: any) { err.value = e.message; }
}

function goRegister() {
  router.push({ path: '/visitor/self-register', query: { sceneId: entry.value?.sceneId || 'gate' } });
}
function goQuery() { router.push('/visitor'); }

onMounted(resolveEntry);
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>{{ entry?.tenant?.name || '访客通' }} · 扫码入口</h2>
      <div v-if="err" class="msg err">{{ err }}</div>
      <template v-if="entry">
        <div class="row"><span class="k">入口</span><b>{{ entry.sceneId }}</b></div>
        <div v-if="entry.tenant?.welcomeText" class="msg">{{ entry.tenant.welcomeText }}</div>
        <div v-if="!logged" style="margin-top:16px">
          <p class="codebox">首次使用请凭手机号验证码登录（无需密码），随后可预约登记与查询预约。</p>
          <label>手机号</label><input v-model="phone" placeholder="请输入手机号" />
          <label>验证码</label>
          <div style="display:flex;gap:8px">
            <input v-model="code" placeholder="6 位验证码" />
            <button class="ghost" @click="sendCode">获取验证码</button>
          </div>
          <div style="margin-top:12px"><button class="block" @click="visitorLogin">登录并继续</button></div>
          <div v-if="msg" class="msg ok">{{ msg }}</div>
        </div>
        <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
          <button :disabled="!logged" @click="goRegister">预约登记（自助登记）</button>
          <button class="ghost" :disabled="!logged" @click="goQuery">查询我的预约</button>
        </div>
        <div v-if="!logged" class="msg">登录后即可预约登记与查询预约</div>
      </template>
      <div v-else-if="!err" class="msg">正在解析入口码...</div>
    </div>
  </div>
</template>
