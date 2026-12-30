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
const checkedOut = ref(false);
const feedbackDone = ref(false);
const score = ref(5);
const comment = ref('');
const offline = ref<any>(null);
const offlineQr = ref('');
const offlineMsg = ref('');
let timer: any = null;

async function load() {
  if (checkedOut.value) return;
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
async function getOfflineCode() {
  offlineMsg.value = '';
  const invitationId = String(route.query.invitationId || '');
  if (!invitationId) return;
  try {
    const r = await api.post('/passes/offline', { invitationId: Number(invitationId) });
    offline.value = r;
    offlineQr.value = await QRCode.toDataURL(r.token, { width: 260, margin: 1, color: { dark: '#0f766e', light: '#ffffff' } });
    offlineMsg.value = '离线码已生成（一次性，约 1 小时内有效），手机断网时也可向门岗出示';
  } catch (e: any) { offlineMsg.value = e.message; }
}
async function checkout() {
  const invitationId = String(route.query.invitationId || '');
  if (!invitationId) return;
  try {
    await api.post(`/visits/${invitationId}/checkout`);
    checkedOut.value = true;
    if (timer) { clearInterval(timer); timer = null; }
  } catch (e: any) { err.value = e.message; }
}

async function submitFeedback() {
  const invitationId = String(route.query.invitationId || '');
  try {
    await api.post('/feedback', { invitationId: Number(invitationId), score: score.value, comment: comment.value });
    feedbackDone.value = true;
  } catch (e: any) { err.value = e.message; }
}

onMounted(load);
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <div class="page">
    <div class="card" style="text-align:center">
      <div class="brand" style="justify-content:center;margin-bottom:6px">
        <img src="../assets/visitorlink-icon.svg" alt="访客通" />
        <span style="text-align:left"><b>访客通</b><small>动态通行码</small></span>
      </div>
      <p class="codebox">{{pass && pass.status===3 ? '生效中' : '待生效'}} ｜ {{countdown}} 秒后自动刷新 · 请勿截图转发</p>
      <div v-if="qr" style="margin:12px auto"><img :src="qr" alt="通行二维码" /></div>
      <div class="digits">{{pass ? pass.digitalCode : '------'}}</div>
      <p class="codebox">上方 6 位数字码供门岗手动输入核验</p>
      <div v-if="pass">
        <div class="row"><span class="k">访客</span><b>{{pass.visitorName}}</b></div>
        <div class="row"><span class="k">有效期</span><span>{{pass.startTime}} ~ {{pass.endTime}}</span></div>
        <div class="row"><span class="k">区域 ID</span><span>{{pass.areaId || '未指定'}}</span></div>
        <div class="row"><span class="k">水印</span><span>{{pass.watermark}}</span></div>
      </div>
      <div style="margin-top:14px"><button class="ghost" @click="load">立即刷新</button></div>
      <div v-if="!checkedOut && !offline" style="margin-top:10px"><button class="ghost block" @click="getOfflineCode">获取离线码（断网可用）</button></div>
      <div v-if="offline" class="scene-box" style="margin-top:14px">
        <div><b>离线通行码（一次性）</b> · {{new Date(offline.expireAt).toLocaleTimeString('zh-CN',{hour12:false})}} 前有效</div>
        <div v-if="offlineQr" style="margin:10px auto"><img :src="offlineQr" alt="离线二维码" /></div>
        <div class="digits">{{offline.digitalCode}}</div>
        <p class="codebox">手机无网络时出示此离线二维码或 6 位数字码，门岗可本地验签放行</p>
      </div>
      <div v-if="offlineMsg" class="msg ok">{{offlineMsg}}</div>
      <div v-if="!checkedOut" style="margin-top:10px"><button class="block" @click="checkout">签离</button></div>
      <div v-if="checkedOut" class="msg">已签离，感谢使用</div>
      <div v-if="checkedOut && !feedbackDone" style="margin-top:12px;text-align:left">
        <div class="row"><span class="k">本次评分</span>
          <span>
            <button v-for="n in 5" :key="n" class="ghost" style="padding:4px 8px;margin-right:4px" :class="{active: score===n}" @click="score=n">{{n}}分</button>
          </span>
        </div>
        <textarea v-model="comment" maxlength="500" placeholder="说说本次访问体验（选填）" style="width:100%;min-height:70px;margin-top:8px"></textarea>
        <div style="margin-top:8px"><button class="block" @click="submitFeedback">提交评价</button></div>
      </div>
      <div v-if="feedbackDone" class="msg">评价已提交</div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
