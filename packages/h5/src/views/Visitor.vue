<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import api from '../api';

const router = useRouter();
const route = useRoute();
const list = ref<any[]>([]);
const err = ref('');
const sceneInfo = ref<any>(null);
const statusMap: any = { 0:'草稿',1:'待审批',2:'待生效',3:'生效中',4:'已完成',5:'已取消',6:'已驳回',7:'待监护人确认' };

async function load() {
  err.value = '';
  try { list.value = await api.get('/invitations/invited'); }
  catch (e: any) { err.value = e.message; }
}
async function resolveScene() {
  const scene = String(route.query.scene || '');
  if (!scene) return;
  try {
    const r = await api.get(`/public/resolve-entry?scene=${encodeURIComponent(scene)}`);
    sceneInfo.value = r;
    localStorage.setItem('vl_tenantCode', r.tenant?.code || 'shiyan');
    localStorage.setItem('vl_sceneId', r.sceneId);
  } catch (e: any) { err.value = e.message; }
}
onMounted(async () => { await resolveScene(); await load(); });

async function openDedicated(id: number) {
  try {
    const r = await api.get(`/invitations/${id}/dedicated-code`);
    router.push({ path: '/visitor/invitation', query: { scene: r.scene } });
  } catch (e: any) { err.value = e.message; }
}
function goPass(id: number) { router.push({ path: '/pass', query: { invitationId: String(id) } }); }
</script>

<template>
  <div class="page">
    <div class="tabs">
      <a href="#/visitor" class="on">我的邀请</a>
      <a href="#/visitor/self-register">自助登记</a>
      <a href="#/verify">核验终端</a>
    </div>
    <div v-if="sceneInfo" class="card">
      <div class="row"><span class="k">扫码入口</span><b>{{ sceneInfo.tenant?.name || '' }} · {{ sceneInfo.sceneId }}</b></div>
    </div>
    <div class="card">
      <h2>我的邀请</h2>
      <div v-if="!list.length" class="msg">暂无邀请，可自助登记来访</div>
      <div v-for="i in list" :key="i.id" class="card" style="background:#fcfcfd">
        <div class="row"><span class="k">预约编号</span><span class="codebox">{{ i.code }}</span></div>
        <div class="row"><span class="k">访客</span><b>{{ i.visitor_name }}</b></div>
        <div class="row"><span class="k">事由</span><span>{{ i.reason }}</span></div>
        <div class="row"><span class="k">时段</span><span>{{ i.start_time }} ~ {{ i.end_time }}</span></div>
        <div class="row"><span class="k">来源</span><span class="tag">{{ i.source === 2 ? '自助登记' : '受邀' }}</span></div>
        <div class="row"><span class="k">状态</span><span>{{ statusMap[i.status] || i.status }}</span></div>
        <div style="margin-top:12px;display:flex;gap:8px">
          <button @click="openDedicated(i.id)">专属码详情</button>
          <button v-if="i.status===2||i.status===3" class="ghost" @click="goPass(i.id)">通行码</button>
        </div>
      </div>
      <div v-if="err" class="msg err">{{ err }}</div>
    </div>
  </div>
</template>
