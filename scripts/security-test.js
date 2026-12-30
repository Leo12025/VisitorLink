/**
 * 访客通 v3.0 安全回归测试：node scripts/security-test.js
 * 覆盖第一阶段安全加固的所有攻击路径，防止修复后回退。
 */
const BASE = process.env.BASE || 'http://localhost:3000';
let passed = 0, fail = 0;

async function api(path, { method = 'GET', token, body, headers } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data; try { data = await res.json(); } catch { data = {}; }
  return { status: res.status, ...data };
}
function check(name, cond, detail) {
  if (cond) { console.log('PASS:', name); passed++; }
  else { console.error('FAIL:', name, detail || ''); fail++; }
}
const isDenied = (r) => r.status === 401 || r.status === 403 || (r.code && r.code !== 0) || r.pass === false;

(async () => {
  // S1: 平台接口匿名不可写
  let r = await api('/api/v1/platform/tenants', { method: 'POST', body: { name: 'X', code: 'sec_test' } });
  check('S1 匿名建租户被拒', isDenied(r), JSON.stringify(r));
  await require('mysql2/promise').createConnection({ host: '127.0.0.1', user: 'root', password: 'root', database: 'visitorlink' })
    .then(async (c) => { await c.execute("DELETE FROM tenant WHERE code='sec_test'"); await c.end(); }).catch(() => {});

  // S1b: 平台登录 + 合法 token 可访问
  const pl = await api('/api/v1/platform/auth/login', { method: 'POST', body: { username: 'admin', password: 'VisitorLink@2026!' } });
  check('S1b 平台账号登录成功', pl.code === 0 && !!pl.data?.token, JSON.stringify(pl));
  if (pl.code === 0) {
    r = await api('/api/v1/platform/tenants', { token: pl.data.token });
    check('S1b 平台 token 可列租户', r.code === 0 && Array.isArray(r.data), JSON.stringify(r).slice(0, 100));
  }

  // S3: 管理员登录必须密码
  r = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001' } });
  check('S3 无密码登录被拒', isDenied(r), JSON.stringify(r));
  r = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001', password: 'wrong' } });
  check('S3 错误密码被拒', isDenied(r), JSON.stringify(r));
  const login = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001', password: 'Admin@123456' } });
  check('S3 正确密码登录成功', login.code === 0 && !!login.data?.token);
  const adminToken = login.data?.token;
  if (!adminToken) { console.error('无法继续：管理员登录失败'); process.exit(1); }

  // S4: 访客 token 不能访问管理接口
  const guest = await api('/api/v1/auth/wx-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13700009999' } });
  check('获取访客 token', guest.code === 0, JSON.stringify(guest));
  if (guest.code === 0) {
    r = await api('/api/v1/admin/persons', { token: guest.data.token });
    check('S4 访客访问管理接口被拒', isDenied(r), JSON.stringify(r));
    r = await api('/api/v1/admin/channels', { method: 'PUT', token: guest.data.token, body: { channelType: 'dingtalk', corpId: 'evil' } });
    check('S4 访客改渠道凭据被拒', isDenied(r), JSON.stringify(r));
  }

  // S2: 伪造 JWT（旧默认密钥 + 缺少 issuer/audience）被拒
  const jwt = require('jsonwebtoken');
  const forged = jwt.sign({ tenantId: 1, userId: 1, role: 3 }, 'visitorlink-dev-secret-2026');
  r = await api('/api/v1/admin/persons', { token: forged });
  check('S2 旧默认密钥伪造 JWT 被拒', isDenied(r), JSON.stringify(r));
  const forged2 = jwt.sign({ tenantId: 1, userId: 1, role: 3 }, 'visitorlink-LOCAL-DEV-ONLY-change-me-2026');
  r = await api('/api/v1/admin/persons', { token: forged2 });
  check('S2 缺 issuer/audience 的 JWT 被拒', isDenied(r), JSON.stringify(r).slice(0, 100));

  // S4b: 平台 token 不能访问租户接口
  if (pl.code === 0) {
    r = await api('/api/v1/admin/persons', { token: pl.data.token });
    check('S4b 平台 token 访问租户接口被拒', isDenied(r), JSON.stringify(r));
  }

  // S5: 伪造审批回调被拒（无签名）
  r = await api('/api/v1/callback/approval/dingtalk', { method: 'POST', body: { externalId: 'fake', result: 'agree' } });
  check('S5 无签名回调被拒', isDenied(r), JSON.stringify(r));

  // M1: 专属码解析不泄露 dedicated_secret，且免登录可达
  const inv = await api('/api/v1/invitations', { method: 'POST', token: adminToken, body: {
    visitorName: '安全测试访客', visitorPhone: '13700008888', reason: 'sec', needApproval: false,
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString()
  } });
  const dc = await api(`/api/v1/invitations/${inv.data.id}/dedicated-code`, { token: adminToken });
  const pub = await api(`/api/v1/public/resolve-invite?scene=${encodeURIComponent(dc.data.scene)}`);
  check('M1 免登录解析专属码可用', pub.code === 0, JSON.stringify(pub).slice(0, 150));
  check('M1 解析不泄露 dedicated_secret', !JSON.stringify(pub).includes('dedicated_secret'));
  if (guest.code === 0) {
    r = await api(`/api/v1/invitations/${inv.data.id}/dedicated-code`, { token: guest.data.token });
    check('M1 访客不能获取他人专属码', isDenied(r), JSON.stringify(r));
    r = await api(`/api/v1/invitations/${inv.data.id}/cancel`, { method: 'POST', token: guest.data.token, body: {} });
    check('M1 访客不能撤销他人邀约', isDenied(r), JSON.stringify(r));
  }

  // M3: 入口码 secret 不外泄
  r = await api('/api/v1/admin/entry-codes', { token: adminToken });
  check('M3 入口码 secret 不外泄', !JSON.stringify(r).includes('"secret"'), JSON.stringify(r).slice(0, 150));

  // M2: 核验需门岗/管理员角色
  const testPass = await api(`/api/v1/passes/current?invitationId=${inv.data.id}`, { token: adminToken });
  check('可获取测试凭证', testPass.code === 0, JSON.stringify(testPass).slice(0, 150));
  if (guest.code === 0) {
    r = await api('/api/v1/device/verify', { method: 'POST', token: guest.data.token, body: { token: testPass.data.token, deviceId: 'WEB-VERIFY-01', method: 1 } });
    check('M2 访客不能调用核验接口', isDenied(r), JSON.stringify(r));
  }
  r = await api('/api/v1/device/verify', { method: 'POST', token: adminToken, body: { token: testPass.data.token, deviceId: 'UNREGISTERED-DEVICE', method: 1 } });
  check('M2 未登记设备核验被拒', r.data?.pass === false && /设备/.test(r.data?.reason || ''), JSON.stringify(r));

  // S6: wx-login 不可免密冒充校内员工/管理员/门岗
  r = await api('/api/v1/auth/wx-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001' } });
  check('S6 wx-login 不可免密冒充租户管理员', isDenied(r), JSON.stringify(r));
  r = await api('/api/v1/auth/wx-login', { method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000003' } });
  check('S6 wx-login 不可免密冒充门岗', isDenied(r), JSON.stringify(r));

  // 规则字段错配回归：两种命名都能保存
  r = await api('/api/v1/admin/rules', { method: 'PUT', token: adminToken, body: { max_count: 10, max_days: 7, need_approval: 1, self_register_enabled: 1, self_register_need_approval: 1 } });
  check('规则 snake_case 保存不报错', r.code === 0, JSON.stringify(r));

  console.log(`\n安全回归测试：${passed} 通过 / ${fail} 失败`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
