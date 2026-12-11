<script setup lang="ts">
import { ref, onMounted } from 'vue';
import api from '../api';

const list = ref<any[]>([]);
const err = ref('');
async function load() {
  try { list.value = await api.get('/approvals/pending'); }
  catch (e: any) { err.value = e.message; }
}
onMounted(load);
async function act(id: number, action: 'approve'|'reject') {
  try {
    await api.post(`/approvals/${id}/${action}`, action === 'reject' ? { comment: 'H5 管理端驳回' } : {});
    await load();
  } catch (e: any) { err.value = e.message; }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>审批待办（管理端）</h2>
      <div v-if="!list.length" class="msg">暂无待办</div>
      <div v-for="i in list" :key="i.id" class="card" style="background:#fcfcfd">
        <div class="row"><span class="k">访客</span><b>{{i.visitor_name}}</b></div>
        <div class="row"><span class="k">手机号</span><span>{{i.visitor_phone}}</span></div>
        <div class="row"><span class="k">事由</span><span>{{i.reason}}</span></div>
        <div style="margin-top:10px;display:flex;gap:8px">
          <button @click="act(i.id,'approve')">通过</button>
          <button class="ghost" @click="act(i.id,'reject')">驳回</button>
        </div>
      </div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
