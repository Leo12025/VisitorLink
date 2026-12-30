<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { Html5Qrcode } from 'html5-qrcode';
import api from '../api';

const digital = ref('');
const result = ref<any>(null);
const err = ref('');
const scanning = ref(false);
const devices = ref<any[]>([]);
const deviceId = ref(localStorage.getItem('vl_deviceId') || '');
const appointment = computed(() => result.value?.appointment || null);
let scanner: Html5Qrcode | null = null;
let lastAt = 0;
let audioCtx: any = null;
let clearTimer: any = null;

async function loadDevices() {
  try {
    devices.value = await api.get('/admin/verify-devices');
    if (!deviceId.value || !devices.value.some((d) => d.id === deviceId.value)) {
      deviceId.value = devices.value[0]?.id || '';
    }
    if (deviceId.value) localStorage.setItem('vl_deviceId', deviceId.value);
    if (!devices.value.length) err.value = '未获取到本校核验设备，请先用管理员/门岗账号登录';
  } catch (e: any) {
    devices.value = [];
    err.value = '核验需门岗/管理员账号，请先到首页登录对应账号（' + e.message + '）';
  }
}
function onDeviceChange() {
  if (deviceId.value) localStorage.setItem('vl_deviceId', deviceId.value);
}

async function verify(payload: any) {
  err.value = '';
  if (!deviceId.value) { err.value = '请先选择核验设备'; return; }
  try {
    const r = await api.post('/device/verify', {
      ...payload, deviceId: deviceId.value, method: payload.digitalCode ? 2 : 1
    });
    result.value = r;
    beep(r.pass);
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = setTimeout(() => { result.value = null; }, 15000);
  } catch (e: any) {
    err.value = String(e.message || '').includes('权限')
      ? '核验需门岗/管理员权限，请先到首页登录门岗或管理员账号' : e.message;
  }
}
function verifyDigital() {
  if (!/^\d{6}$/.test(digital.value)) { err.value = '请输入 6 位数字码'; return; }
  verify({ digitalCode: digital.value });
  digital.value = '';
}

function beep(pass: boolean) {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!audioCtx) audioCtx = new Ctx();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = pass ? 880 : 220;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start(); osc.stop(ctx.currentTime + 0.4);
  } catch {}
}

async function startScan() {
  err.value = '';
  if (!navigator.mediaDevices?.getUserMedia) { err.value = '当前环境不支持摄像头（需 HTTPS 或 localhost）'; return; }
  try {
    if (!scanner) scanner = new Html5Qrcode('qr-reader');
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, (text) => {
      const now = Date.now();
      if (now - lastAt < 2500) return; // 防重复扫码
      lastAt = now;
      let token = text;
      try { const parsed = JSON.parse(text); token = parsed.token || text; } catch {}
      verify({ token });
    }, () => {});
    scanning.value = true;
  } catch (e: any) { err.value = '摄像头启动失败：' + e.message; }
}
async function stopScan() {
  if (scanner && scanning.value) { await scanner.stop(); scanning.value = false; }
}
onMounted(loadDevices);
onUnmounted(stopScan);
</script>

<template>
  <div class="verify-page">
    <header>
      <div class="brand"><img class="mark" src="../assets/visitorlink-icon.svg" alt="" /><span class="dot"></span> 访客通 · 核验终端</div>
      <div class="clock">{{new Date().toLocaleTimeString('zh-CN',{hour12:false})}}</div>
    </header>

    <div class="device-bar">
      <label>核验设备</label>
      <select v-model="deviceId" @change="onDeviceChange">
        <option v-for="d in devices" :key="d.id" :value="d.id">{{ d.name }}（{{ d.id }}）</option>
      </select>
      <a href="#/">返回首页登录</a>
    </div>

    <div class="grid">
      <section class="panel">
        <h2>6 位数字码核验</h2>
        <p class="hint">访客通行码页会显示 6 位数字码，输入后点击核验</p>
        <input v-model="digital" class="digits-input" maxlength="6" inputmode="numeric" placeholder="------" @keyup.enter="verifyDigital" />
        <button class="big-btn" @click="verifyDigital">核 验</button>
      </section>

      <section class="panel">
        <h2>扫码核验</h2>
        <p class="hint">将访客动态二维码对准摄像头，自动核验</p>
        <div id="qr-reader" class="reader"></div>
        <button v-if="!scanning" class="big-btn ghost" @click="startScan">开启摄像头扫码</button>
        <button v-else class="big-btn ghost" @click="stopScan">关闭摄像头</button>
      </section>
    </div>

    <div v-if="result" class="result-overlay" :class="result.pass ? 'pass' : 'deny'">
      <div class="result-icon">{{result.pass ? '✓' : '✗'}}</div>
      <div class="result-title">{{result.pass ? '放行' : '拒绝'}}</div>
      <div class="result-sub" v-if="result.pass">访客：{{result.personName}} ｜ {{result.note || '请人工放行'}}</div>
      <div class="result-sub" v-else>原因：{{result.reason}}</div>
      <div v-if="appointment" class="appointment">
        <h3>预约信息</h3>
        <div><span>预约编号</span><b>{{ appointment.code }}</b></div>
        <div><span>访客姓名</span><b>{{ appointment.visitorName }}<em v-if="appointment.isMinor">（未成年人）</em></b></div>
        <div><span>访客手机</span><b>{{ appointment.visitorPhone }}</b></div>
        <div><span>来访事由</span><b>{{ appointment.reason }}</b></div>
        <div><span>预约时段</span><b>{{ appointment.startTime }} ~ {{ appointment.endTime }}</b></div>
        <div><span>授权区域</span><b>{{ appointment.areaName }}</b></div>
        <div><span>邀请人</span><b>{{ appointment.inviterName || '自助登记' }}</b></div>
        <div><span>来源</span><b>{{ appointment.source === 2 ? '自助登记' : '教职工邀约' }}</b></div>
        <div><span>核验设备</span><b>{{ appointment.deviceName || deviceId }}</b></div>
      </div>
    </div>

    <div v-if="err" class="errbar">{{err}}</div>
    <footer>闸机 / 门岗终端演示页 ｜ 本期人工放行，开闸接口已预留 ｜ <a href="#/">返回首页</a></footer>
  </div>
</template>

<style scoped>
.verify-page{min-height:100vh;background:#0f172a;color:#e2e8f0;padding:0 24px 20px}
header{display:flex;align-items:center;justify-content:space-between;padding:20px 0;border-bottom:1px solid #1e293b}
.brand{font-size:22px;font-weight:600;display:flex;align-items:center;gap:10px}
.brand img.mark{width:32px;height:32px;border-radius:8px;flex:none}
.dot{width:12px;height:12px;border-radius:50%;background:#14b8a6;box-shadow:0 0 12px #14b8a6}
.clock{font-size:20px;font-family:monospace;color:#94a3b8}
.device-bar{display:flex;align-items:center;gap:12px;max-width:1100px;margin:16px auto 0;color:#94a3b8;font-size:14px}
.device-bar select{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:8px 12px;font-size:14px}
.device-bar a{margin-left:auto;color:#5eead4}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:20px;max-width:1100px;margin-left:auto;margin-right:auto}
.panel{background:#1e293b;border:1px solid #334155;border-radius:20px;padding:30px}
.panel h2{margin:0 0 6px;font-size:22px;color:#fff}
.hint{color:#94a3b8;font-size:14px;margin:0 0 20px}
.digits-input{width:100%;background:#0f172a;border:2px solid #475569;border-radius:14px;padding:20px;font-size:52px;letter-spacing:16px;text-align:center;color:#5eead4;font-family:monospace;outline:none}
.digits-input:focus{border-color:#14b8a6}
.big-btn{width:100%;margin-top:20px;background:#0d9488;color:#fff;border:none;border-radius:14px;padding:18px;font-size:20px;font-weight:600;cursor:pointer}
.big-btn.ghost{background:transparent;border:2px solid #14b8a6;color:#5eead4}
.reader{width:100%;min-height:260px;background:#0f172a;border-radius:14px;overflow:hidden}
.result-overlay{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:50;background:rgba(15,23,42,.92)}
.result-overlay.pass{background:rgba(6,78,59,.96)}
.result-overlay.deny{background:rgba(127,29,29,.96)}
.result-icon{font-size:96px;line-height:1;font-weight:700}
.result-title{font-size:56px;font-weight:700;margin-top:6px}
.result-sub{font-size:20px;margin-top:10px;opacity:.9}
.appointment{margin-top:20px;background:rgba(255,255,255,.12);border-radius:14px;padding:16px 24px;min-width:440px;max-width:92vw;text-align:left;font-size:15px}
.appointment h3{margin:0 0 10px;font-size:18px}
.appointment div{display:flex;justify-content:space-between;gap:24px;margin:6px 0}
.appointment span{opacity:.75}
.appointment em{font-style:normal;color:#fde68a;margin-left:6px}
.errbar{position:fixed;left:50%;transform:translateX(-50%);bottom:60px;background:#7f1d1d;color:#fff;padding:12px 24px;border-radius:10px;z-index:60}
footer{text-align:center;color:#64748b;font-size:13px;margin-top:40px}
footer a{color:#5eead4}
@media(max-width:760px){.grid{grid-template-columns:1fr;margin-top:16px}.panel{padding:20px}.brand{font-size:18px}.result-title{font-size:48px}.appointment{min-width:0}}
</style>
