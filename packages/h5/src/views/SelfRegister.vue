<script setup lang="ts">
import { ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import api from '../api';

const router = useRouter();
const route = useRoute();
const f = ref<any>({
  visitorName: '', visitorPhone: '', isMinor: false, guardianName: '', guardianPhone: '',
  guardianRelation: '', reason: '', sceneId: String(route.query.sceneId || localStorage.getItem('vl_sceneId') || 'gate')
});
const err = ref(''); const msg = ref('');
const relations = ['父亲','母亲','祖父母','其他监护人'];

async function submit() {
  err.value = ''; msg.value = '';
  if (!f.value.visitorName || !f.value.visitorPhone) { err.value = '请填写姓名和手机号'; return; }
  try {
    const r = await api.post('/visits/self-register', {
      ...f.value,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 2 * 3600e3).toISOString()
    });
    msg.value = f.value.isMinor ? '登记成功，请监护人完成确认' : (r.status === 2 ? '登记成功，可直接领取通行码' : '登记成功，等待审批，可在「我的邀请」查询进度');
    setTimeout(() => {
      if (f.value.isMinor) router.push({ path: '/guardian', query: { id: String(r.id) } });
      else if (r.status === 2) router.push({ path: '/pass', query: { invitationId: String(r.id) } });
      else router.push('/visitor');
    }, 800);
  } catch (e: any) { err.value = e.message; }
}
</script>

<template>
  <div class="page">
    <div class="tabs">
      <a href="#/visitor">我的邀请</a>
      <a href="#/visitor/self-register" class="on">自助登记</a>
      <a href="#/verify">核验终端</a>
    </div>
    <div class="card">
      <h2>自助登记来访</h2>
      <p class="codebox">未成年人需由监护人协助填写，监护人信息将用于核验与追溯。</p>
      <label>访客姓名</label><input v-model="f.visitorName" placeholder="请输入姓名" />
      <label>访客手机号</label><input v-model="f.visitorPhone" placeholder="请输入手机号" />
      <label>是否未成年人</label>
      <select v-model="f.isMinor"><option :value="false">否</option><option :value="true">是</option></select>
      <template v-if="f.isMinor">
        <label>监护人姓名</label><input v-model="f.guardianName" placeholder="监护人姓名" />
        <label>监护人手机号</label><input v-model="f.guardianPhone" placeholder="监护人手机号" />
        <label>与访客关系</label>
        <select v-model="f.guardianRelation"><option value="">请选择</option><option v-for="r in relations" :key="r" :value="r">{{r}}</option></select>
      </template>
      <label>来访事由</label><input v-model="f.reason" placeholder="如：家长会、送材料" />
      <label>登记入口 sceneId</label><input v-model="f.sceneId" />
      <div style="margin-top:16px"><button class="block" @click="submit">提交登记</button></div>
      <div v-if="msg" class="msg ok">{{msg}}</div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
