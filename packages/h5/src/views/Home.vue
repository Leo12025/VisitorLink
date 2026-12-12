<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import api from '../api';

const router = useRouter();
const tenantCode = ref(localStorage.getItem('vl_tenantCode') || 'shiyan');
const phone = ref(localStorage.getItem('vl_phone') || '13800000001');
const password = ref('Admin@123456');
const msg = ref('');
const err = ref('');
const logged = ref(!!localStorage.getItem('vl_token'));

async function login() {
  msg.value = ''; err.value = '';
  try {
    const r = await api.post('/auth/wx-login', { tenantCode: tenantCode.value, phone: phone.value, password: password.value });
    localStorage.setItem('vl_token', r.token);
    localStorage.setItem('vl_tenantCode', tenantCode.value);
    localStorage.setItem('vl_phone', phone.value);
    logged.value = true;
    msg.value = `已登录租户 ${r.tenantId}`;
  } catch (e: any) { err.value = e.message; }
}
function go(path: string) { router.push(path); }
function logout() { localStorage.removeItem('vl_token'); logged.value = false; }
</script>

<template>
  <div class="page">
    <div class="hero">
      <div class="brand">
        <img src="../assets/visitorlink-icon.svg" alt="访客通" />
        <span><b>访客通</b><small>VISITORLINK</small></span>
      </div>
      <p>一码通行 · 安心到访 ｜ 快速功能验证版（与小程序共用同一套 API）</p>
    </div>

    <div v-if="!logged" class="card">
      <h2>登录（演示）</h2>
      <label>学校编码</label>
      <input v-model="tenantCode" placeholder="shiyan" />
      <label>手机号</label>
      <input v-model="phone" placeholder="13800000001" />
      <label>密码</label>
      <input v-model="password" type="password" placeholder="Admin@123456" />
      <div style="margin-top:16px"><button class="block" @click="login">登录</button></div>
      <div v-if="msg" class="msg ok">{{msg}}</div>
      <div v-if="err" class="msg err">{{err}}</div>
      <p class="codebox" style="margin-top:14px">演示账号：shiyan / 13800000001 / Admin@123456<br/>sanzHong / 13900000001 / Admin@123456</p>
    </div>

    <div v-else class="card">
      <h2>选择端</h2>
      <div class="row"><span>访客端</span><button @click="go('/visitor')">查看邀请 / 自助登记 / 通行码</button></div>
      <div class="row"><span>邀约端</span><button @click="go('/invite')">发起邀约并生成专属码</button></div>
      <div class="row"><span>管理端</span><button @click="go('/manage/approvals')">审批待办</button></div>
      <div class="row"><span>核验终端</span><button @click="go('/verify')">独立大屏核验页</button></div>
      <div style="margin-top:16px"><button class="ghost block" @click="logout">退出登录</button></div>
    </div>
  </div>
</template>
