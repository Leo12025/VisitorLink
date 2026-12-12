/** 访客通 v3.0 冒烟测试：node scripts/smoke.js */
const BASE = process.env.BASE || 'http://localhost:3000';

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ...(await res.json()) };
}

function assert(cond, msg) {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; throw new Error(msg); }
  console.log('PASS:', msg);
}

(async () => {
  const t1 = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001', password: 'Admin@123456' } });
  assert(t1.code === 0 && t1.data.token, '租户1管理员登录');
  const a = t1.data.token;

  const t2 = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'sanzHong', phone: '13900000001', password: 'Admin@123456' } });
  assert(t2.code === 0 && t2.data.token, '租户2管理员登录');
  const b = t2.data.token;

  const brand = await api('/api/v1/public/tenant-brand?tenantCode=shiyan');
  assert(brand.code === 0 && brand.data.code === 'shiyan' && !!brand.data.logoUrl, '租户品牌公开查询');
  const brandMissing = await api('/api/v1/public/tenant-brand?tenantCode=missing');
  assert(brandMissing.code !== 0, '未知租户品牌查询被拒');

  const tenantOptions = await api('/api/v1/public/tenants');
  assert(tenantOptions.code === 0 && tenantOptions.data.some((t) => t.code === 'shiyan') && tenantOptions.data.every((t) => !('password' in t)), '公开租户选项列表');
  const tenantSearch = await api(`/api/v1/public/tenants?keyword=${encodeURIComponent('实验')}`);
  assert(tenantSearch.code === 0 && tenantSearch.data.some((t) => t.code === 'shiyan'), '租户选项搜索');

  const emp = await api('/api/v1/auth/employee-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000002', password: 'Teacher@123456' } });
  assert(emp.code === 0 && emp.data.token && emp.data.user.role === 1, '员工登录');
  const e = emp.data.token;

  const gate = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000003', password: 'Admin@123456' } });
  assert(gate.code === 0 && gate.data.token, '门岗账号登录');
  const g = gate.data.token;

  const inv = await api('/api/v1/invitations', { method: 'POST', token: e, body: {
    visitorName: 'TestVisitor', visitorPhone: '13700001111', areaId: 1, reason: 'smoke',
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString()
  } });
  assert(inv.code === 0 && inv.data.id, '创建邀约');
  const invId = inv.data.id;

  const cross = await api(`/api/v1/passes/current?invitationId=${invId}`, { token: b });
  assert(cross.code !== 0 || !cross.data || !cross.data.token, '跨租户无法领取租户1凭证');

  const dc = await api(`/api/v1/invitations/${invId}/dedicated-code`, { token: a });
  assert(dc.code === 0 && dc.data.scene, '生成单次邀约专属码');
  const resolved = await api(`/api/v1/invitations/resolve?scene=${encodeURIComponent(dc.data.scene)}`, { token: a });
  assert(resolved.code === 0 && resolved.data.invitation.id === invId, '专属码解析直达该邀约');

  const pending = await api('/api/v1/approvals/pending', { token: a });
  assert(pending.code === 0 && pending.data.some((x) => x.invitation_id === invId), '审批待办出现');
  const todo = pending.data.find((x) => x.invitation_id === invId);
  const approved = await api(`/api/v1/approvals/${todo.id}/approve`, { method: 'POST', token: a, body: {} });
  assert(approved.code === 0, '审批通过');

  const pass = await api(`/api/v1/passes/current?invitationId=${invId}`, { token: a });
  assert(pass.code === 0 && pass.data.token && /^\d{6}$/.test(pass.data.digitalCode), '生成二维码与6位数字码');

  const v1 = await api('/api/v1/device/verify', { method: 'POST', token: a, body: { token: pass.data.token, deviceId: 'MINI-GATE-01', method: 1 } });
  assert(v1.code === 0 && v1.data.pass === true, '二维码核验放行');

  const pass2 = await api(`/api/v1/passes/current?invitationId=${invId}`, { token: a });
  const v2 = await api('/api/v1/device/verify', { method: 'POST', token: a, body: { digitalCode: pass2.data.digitalCode, deviceId: 'MINI-GATE-01', method: 2 } });
  assert(v2.code === 0 && v2.data.pass === true, '数字码核验放行');

  const badMinor = await api('/api/v1/visits/self-register', { method: 'POST', token: a, body: {
    visitorName: 'Minor', visitorPhone: '13700002222', isMinor: true, sceneId: 'gate'
  } });
  assert(badMinor.code !== 0, '未成年人缺少监护人信息被拒');

  const self = await api('/api/v1/visits/self-register', { method: 'POST', token: a, body: {
    visitorName: 'MinorWithGuardian', visitorPhone: '13700003333', isMinor: true,
    guardianName: 'Parent', guardianPhone: '13700004444', guardianRelation: '父亲', sceneId: 'gate',
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString()
  } });
  assert(self.code === 0 && self.data.source === 2, '自助登记（监护人协助）成功');

  const dash = await api('/api/v1/admin/dashboard', { token: a });
  assert(dash.code === 0 && dash.data.total >= 2, '管理看板数据');

  const codes = await api('/api/v1/admin/entry-codes', { token: a });
  assert(codes.code === 0 && codes.data.some((c) => c.scene_id === 'gate') && codes.data.some((c) => c.code_type === 1), '固定邀约码与多个访客码');
  assert(codes.data.every((c) => c.scene_id === c.sceneId && c.code_type === c.codeType), '列表字段兼容 camelCase 别名');

  const selfInv = await api('/api/v1/invitations', { method: 'POST', token: a, body: {
    visitorName: 'SelfApprovalVisitor', visitorPhone: '13700008888', areaId: 1, reason: 'self-approval-guard',
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString()
  } });
  assert(selfInv.code === 0 && selfInv.data.id, '管理员代发邀约成功');
  const adminPending = await api('/api/v1/approvals/pending', { token: a });
  assert(!adminPending.data.some((x) => x.invitation_id === selfInv.data.id), '发起人待办不对本人展示');
  const gatePending = await api('/api/v1/approvals/pending', { token: g });
  const selfTodo = gatePending.data.find((x) => x.invitation_id === selfInv.data.id);
  assert(!!selfTodo, '门岗可见该待办');
  const selfApprove = await api(`/api/v1/approvals/${selfTodo.id}/approve`, { method: 'POST', token: a, body: {} });
  assert(selfApprove.code !== 0, '不可审批自己发起的邀约');

  const earlyFeedback = await api('/api/v1/feedback', { method: 'POST', token: a, body: { invitationId: invId, score: 5 } });
  assert(earlyFeedback.code !== 0, '签离前提交评价被拒');
  const crossCheckout = await api(`/api/v1/visits/${invId}/checkout`, { method: 'POST', token: b });
  assert(crossCheckout.code !== 0, '跨租户签离被拒');

  const checkout = await api(`/api/v1/visits/${invId}/checkout`, { method: 'POST', token: a });
  assert(checkout.code === 0 && checkout.data.ok === true, '访客签离成功');
  const feedback = await api('/api/v1/feedback', { method: 'POST', token: a, body: { invitationId: invId, score: 5, comment: '体验很好' } });
  assert(feedback.code === 0 && feedback.data.id, '签离后评价成功');
  const feedbackUpdate = await api('/api/v1/feedback', { method: 'POST', token: a, body: { invitationId: invId, score: 4, comment: '流程顺畅' } });
  assert(feedbackUpdate.code === 0 && feedbackUpdate.data.updated === true, '重复评价更新同一条记录');

  console.log('\n全部冒烟测试通过');
})().catch((e) => { console.error(e.message); process.exit(1); });
