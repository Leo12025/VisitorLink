<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';

const route = useRoute();
const router = useRouter();
const inv = ref<any>(null);
const err = ref('');

onMounted(async () => {
  const scene = String(route.query.scene || '');
  if (!scene) { err.value = '缺少专属码 scene'; return; }
  try {
    const phone = localStorage.getItem('vl_phone') || '';
    const r = await api.get(`/public/resolve-invite?scene=${encodeURIComponent(scene)}&phone=${encodeURIComponent(phone)}`);
    inv.value = r.invitation;
  } catch (e: any) { err.value = e.message; }
});
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>单次邀约专属码</h2>
      <div v-if="err" class="msg err">{{err}}</div>
      <template v-if="inv">
        <div class="row"><span class="k">访客</span><b>{{inv.visitor_name}}</b></div>
        <div class="row"><span class="k">事由</span><span>{{inv.reason}}</span></div>
        <div class="row"><span class="k">时段</span><span>{{inv.start_time}} ~ {{inv.end_time}}</span></div>
        <div class="row"><span class="k">编号</span><span class="codebox">{{inv.code}}</span></div>
        <div style="margin-top:16px"><button class="block" @click="router.push({path:'/pass',query:{invitationId:String(inv.id)}})">领取通行码</button></div>
      </template>
      <div v-else-if="!err" class="msg">正在解析专属码...</div>
    </div>
  </div>
</template>
