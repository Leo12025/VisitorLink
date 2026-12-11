<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import api from '../api';

const router = useRouter();
const f = ref<any>({ visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true });
const err = ref(''); const msg = ref('');

async function submit() {
  err.value = ''; msg.value = '';
  if (!f.value.visitorName || !f.value.visitorPhone) { err.value = '请填写访客姓名和手机号'; return; }
  try {
    const r = await api.post('/invitations', {
      ...f.value,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 2 * 3600e3).toISOString()
    });
    const dc = await api.get(`/invitations/${r.id}/dedicated-code`);
    msg.value = '邀约已创建，专属码 scene 已复制到剪贴板';
    try { await navigator.clipboard.writeText(dc.scene); } catch {}
    setTimeout(() => router.push({ path: '/visitor/invitation', query: { scene: dc.scene } }), 800);
  } catch (e: any) { err.value = e.message; }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>发起邀约 · 生成专属码</h2>
      <label>访客姓名</label><input v-model="f.visitorName" placeholder="请输入访客姓名" />
      <label>访客手机号</label><input v-model="f.visitorPhone" placeholder="请输入手机号" />
      <label>来访事由</label><input v-model="f.reason" placeholder="如：家长会、业务办理" />
      <label>区域 ID</label><input v-model="f.areaId" type="number" />
      <label>需要审批</label>
      <select v-model="f.needApproval"><option :value="true">是</option><option :value="false">否（直接待生效）</option></select>
      <div style="margin-top:16px"><button class="block" @click="submit">创建邀约并生成专属码</button></div>
      <div v-if="msg" class="msg ok">{{msg}}</div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
