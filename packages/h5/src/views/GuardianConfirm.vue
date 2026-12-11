<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import api from '../api';

const route = useRoute();
const phone = ref(''); const code = ref('');
const msg = ref(''); const err = ref(''); const done = ref(false);

async function submit() {
  err.value = ''; msg.value = '';
  if (!phone.value || !code.value) { err.value = '请填写监护人手机号与验证码'; return; }
  try {
    await api.post(`/public/guardian-confirm/${route.query.id}`, { phone: phone.value, code: code.value });
    done.value = true;
    msg.value = '监护人已确认，登记已进入审批流程';
  } catch (e: any) { err.value = e.message; }
}
</script>

<template>
  <div class="page">
    <div class="card">
      <h2>监护人确认</h2>
      <p class="codebox">未成年人来访需监护人确认。演示验证码：123456（生产环境通过短信下发）</p>
      <label>监护人手机号</label><input v-model="phone" placeholder="填写登记时预留的手机号" />
      <label>验证码</label><input v-model="code" maxlength="6" placeholder="6 位验证码" />
      <div style="margin-top:16px"><button class="block" :disabled="done" @click="submit">确认授权</button></div>
      <div v-if="msg" class="msg ok">{{msg}}</div>
      <div v-if="err" class="msg err">{{err}}</div>
    </div>
  </div>
</template>
