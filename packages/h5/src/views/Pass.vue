<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import QRCode from 'qrcode';
import api from '../api';

const route = useRoute();
const pass = ref<any>(null);
const qr = ref('');
const countdown = ref(60);
const err = ref('');
let timer: any = null;

async function load() {
  err.value = '';
  const invitationId = String(route.query.invitationId || '');
  if (!invitationId) { err.value = '缺少邀约 ID'; return; }
  try {
    const p = await api.get(`/passes/current?invitationId=${invitationId}`);
    pass.value = p;
    countdown.value = 60;
    // 二维码内容：token 明文（不含身份信息），门岗终端扫码后提交该 token 核验
    qr.value = await QRCode.toDataURL(p.token, { width: 260, margin: 1, color: { dark: '#16324f', light: '#ffffff' } });
    if (!timer) timer = setInterval(() => {
      if (countdown.value <= 1) load();
      else countdown.value--;
    }, 1000);
  } catch (e: any) { err.value = e.message; }
}
onMounted(load);
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <div class="page">
    <div class="card" style="text-align:center">
      <h2>访客通 · 动态通行码</h2>
      <p class="codebox">{{pass && pass.status===3 ? '生效中' : '待生效'}} ｜ {{countdown}} 秒后自动刷新 · 请勿截图转发</p>
      <div v-if="qr" style="margin:12px auto"><img :src="qr" alt="通行二维码" /></div>
      <div class="digits">{{pass ? pass.digitalCode : '------'}}</div>
      <p class="codebox">上方 6 位数字码供门岗手动输入核验</p>
      <div v-if="pass">
        <div class="row"><span class="k">访客</span><b>{{pass.visitorName}}</b></div>
        <div class="row"><span class="k">有效期</span><span>{{pass.startTime}} ~ {{pass.endTime}}</span></div>
        <div class="row"><span class="k">区域 ID</span><span>{{pass.areaId || '未指定'}}</span></div>
        <div class="row"><span class="k">token</span><span class="codebox">{{pass.token}}</span></div>
      </div>
      <div style="margin-top:14px"><button class="ghost" @click="load">立即刷新</button></div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
