<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { Html5Qrcode } from 'html5-qrcode';
import api from '../api';
import {
  initOfflineStorage, offlineStorageMode,
  loadPackage, savePackage, loadQueue, clearQueue, queueLog,
  verifyOffline, decodeOfflineToken, type OfflinePackage,
} from '../utils/offline-verify';

const digital = ref('');
const result = ref<any>(null);
const err = ref('');
const info = ref('');
const scanning = ref(false);
const devices = ref<any[]>([]);
const deviceId = ref(localStorage.getItem('vl_deviceId') || '');
const offlineMode = ref(false);
const offlinePkg = ref<OfflinePackage | null>(null);
const pendingCount = ref(0);
const storageMode = ref('localstorage');
const appointment = computed(() => result.value?.appointment || null);
let scanner: Html5Qrcode | null = null;
let lastAt = 0;
let audioCtx: any = null;
let clearTimer: any = null;

async function refreshOfflineState() {
  offlinePkg.value = await loadPackage(deviceId.value);
  pendingCount.value = (await loadQueue(deviceId.value)).length;
  storageMode.value = offlineStorageMode();
}
function onDeviceChange() {
  if (deviceId.value) localStorage.setItem('vl_deviceId', deviceId.value);
  void refreshOfflineState();
}
async function loadDevices() {
  try {
    devices.value = await api.get('/admin/verify-devices');
    if (!deviceId.value || !devices.value.some((d) => d.id === deviceId.value)) {
      deviceId.value = devices.value[0]?.id || '';
    }
    if (deviceId.value) localStorage.setItem('vl_deviceId', deviceId.value);
    await refreshOfflineState();
    if (!devices.value.length) err.value = '未获取到本校核验设备，请先用管理员/门岗账号登录';
    await syncOffline(true);
  } catch (e: any) {
    devices.value = [];
    err.value = '核验需门岗/管理员账号，请先到首页登录对应账号（' + e.message + '）';
  }
}

/** 联网预同步：先补传离线日志，再拉取最新公钥/离线码索引/撤销与黑名单快照 */
async function syncOffline(silent = false) {
  if (!deviceId.value) return;
  try {
    const queue = await loadQueue(deviceId.value);
    if (queue.length) {
      const up = await api.post('/device/offline-upload', { deviceId: deviceId.value, logs: queue });
      await clearQueue(deviceId.value);
      if (!silent) info.value = `已补传 ${up.accepted} 条离线核验记录` + (up.conflicts?.length ? `，冲突 ${up.conflicts.length} 条：${up.conflicts.map((c: any) => c.code).join(',')}` : '');
    }
    const pkg = await api.post('/device/offline-sync', { deviceId: deviceId.value });
    await savePackage(deviceId.value, pkg);
    await refreshOfflineState();
    if (!silent) info.value = `离线包已同步：有效离线码 ${pkg.active.length} 条，公钥已更新` + (info.value ? '；' + info.value : '');
  } catch (e: any) {
    if (!silent) err.value = '同步失败：' + e.message;
  }
}

function showResult(r: any) {
  result.value = r;
  beep(r.pass);
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => { result.value = null; }, 15000);
}

async function verifyOnline(payload: any) {
  const r = await api.post('/device/verify', {
    ...payload, deviceId: deviceId.value, method: payload.digitalCode ? 2 : 1,
  });
  showResult(r);
}

async function verifyOfflineFlow(raw: string, method: number) {
  const check = await verifyOffline(raw, offlinePkg.value, method);
  if (check.payload) {
    const p = check.payload;
    showResult({
      pass: check.pass,
      reason: check.reason || undefined,
      personName: p.vn,
      isMinor: p.minor,
      note: check.pass ? '离线核验放行（联网后自动补传）' : '离线核验拒绝',
      appointment: {
        code: p.code, visitorName: p.vn, visitorPhone: p.vp, reason: p.rs,
        startTime: p.st, endTime: p.et, areaId: p.aid, areaName: p.an,
        inviterName: p.inv, isMinor: p.minor, source: p.source,
        deviceName: devices.value.find((d) => d.id === deviceId.value)?.name || deviceId.value,
      },
    });
    if (!check.pass) await queueLog(deviceId.value, { nonce: p.nonce, result: 'deny', reason: check.reason, clientTime: Date.now(), method });
    pendingCount.value = (await loadQueue(deviceId.value)).length;
  } else {
    showResult({ pass: false, reason: check.reason, appointment: null });
  }
}

async function verify(payload: any, raw?: string) {
  err.value = ''; info.value = '';
  if (!deviceId.value) { err.value = '请先选择核验设备'; return; }
  const rawValue = raw || payload.token || payload.digitalCode || '';
  const isOfflineToken = !!decodeOfflineToken(rawValue);
  if (offlineMode.value || !navigator.onLine || isOfflineToken) {
    await verifyOfflineFlow(rawValue, payload.digitalCode ? 2 : 1);
    return;
  }
  try { await verifyOnline(payload); }
  catch (e: any) {
    if (!navigator.onLine || String(e.message || '').includes('Network')) {
      offlineMode.value = true;
      await verifyOfflineFlow(rawValue, payload.digitalCode ? 2 : 1);
    } else {
      err.value = String(e.message || '').includes('权限')
        ? '核验需门岗/管理员权限，请先到首页登录门岗或管理员账号' : e.message;
    }
  }
}
function verifyDigital() {
  if (!/^\d{6}$/.test(digital.value)) { err.value = '请输入 6 位数字码'; return; }
  verify({ digitalCode: digital.value }, digital.value);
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
      if (now - lastAt < 2500) return;
      lastAt = now;
      let token = text;
      try { const parsed = JSON.parse(text); token = parsed.token || text; } catch {}
      verify({ token }, token);
    }, () => {});
    scanning.value = true;
  } catch (e: any) { err.value = '摄像头启动失败：' + e.message; }
}
async function stopScan() {
  if (scanner && scanning.value) { await scanner.stop(); scanning.value = false; }
}
function onOnline() { if (pendingCount.value) void syncOffline(); }
onMounted(async () => {
  await initOfflineStorage();
  storageMode.value = offlineStorageMode();
  loadDevices();
  window.addEventListener('online', onOnline);
});
onUnmounted(() => { stopScan(); window.removeEventListener('online', onOnline); });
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
      <button class="mini-btn" :class="{ active: offlineMode }" @click="offlineMode = !offlineMode">
        {{ offlineMode ? '离线核验模式（已开启）' : '切换离线核验模式' }}
      </button>
      <button class="mini-btn" @click="syncOffline()">同步离线包 / 补传</button>
      <span class="pkg-state">有效码 {{ offlinePkg?.active?.length || 0 }} ｜ 待补传 {{ pendingCount }} ｜ 存储 {{ storageMode === 'indexeddb' ? 'IndexedDB' : 'localStorage' }}</span>
      <a href="#/">返回首页</a>
    </div>
    <div v-if="info || err" class="status-bar" :class="{ err: !!err }">{{ err || info }}</div>

    <div class="grid">
      <section class="panel">
        <h2>6 位数字码核验</h2>
        <p class="hint">{{ offlineMode ? '离线模式：输入访客离线码 6 位数字，本地验签放行' : '访客通行码页会显示 6 位数字码，输入后点击核验' }}</p>
        <input v-model="digital" class="digits-input" maxlength="6" inputmode="numeric" placeholder="------" @keyup.enter="verifyDigital" />
        <button class="big-btn" @click="verifyDigital">核 验</button>
      </section>

      <section class="panel">
        <h2>扫码核验</h2>
        <p class="hint">将访客动态二维码或离线二维码对准摄像头，自动核验</p>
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
.device-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;max-width:1100px;margin:16px auto 0;color:#94a3b8;font-size:14px}
.device-bar select{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:8px 12px;font-size:14px}
.mini-btn{background:#1e293b;color:#5eead4;border:1px solid #14b8a6;border-radius:8px;padding:7px 12px;font-size:13px;cursor:pointer}
.mini-btn.active{background:#0d9488;color:#fff}
.pkg-state{color:#94a3b8}
.device-bar a{margin-left:auto;color:#5eead4}
.status-bar{max-width:1100px;margin:10px auto 0;padding:8px 12px;border-radius:8px;background:#164e63;color:#cffafe;font-size:13px}
.status-bar.err{background:#7f1d1d;color:#fee2e2}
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
