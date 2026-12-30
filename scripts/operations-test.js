/** 访客通 v3.0 第三阶段运营与开放接口回归：node scripts/operations-test.js */
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const ROOT = (process.env.BASE || 'http://localhost:3000').replace(/\/+$/, '');
const BASE = ROOT.endsWith('/api/v1') ? ROOT : `${ROOT}/api/v1`;

async function raw(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ...(await res.json()) };
}
async function api(path, opts = {}) {
  const r = await raw(path, opts);
  if (r.code !== 0) throw new Error(`${path} -> ${r.code} ${r.message}`);
  return r.data;
}
function assert(cond, msg) {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; throw new Error(msg); }
  console.log('PASS:', msg);
}
function sign(appSecret, method, path, timestamp, nonce, body) {
  const payload = `${method}\n${path}\n${timestamp}\n${nonce}\n${crypto.createHash('sha256').update(JSON.stringify(body || {})).digest('hex')}`;
  return crypto.createHmac('sha256', appSecret).update(payload).digest('hex');
}

(async () => {
  const login = await api('/auth/admin-login', {
    method: 'POST', body: { tenantCode: 'shiyan', phone: '13800000001', password: 'Admin@123456' },
  });
  const token = login.token;
  assert(!!token, '租户管理员登录');

  const dash = await api('/admin/dashboard', { token });
  assert(dash.total !== undefined && dash.trend !== undefined && dash.scanCount !== undefined, '看板扩展指标可用');
  assert(Array.isArray(dash.trend), '看板趋势数据结构正确');

  const mark = `ops-test-${Date.now()}`;
  const added = await api('/admin/blacklist', {
    method: 'POST', token, body: { phone: '13900009999', reason: mark },
  });
  assert(added.ok === true, '加入黑名单');
  const list = await api('/admin/blacklist', { token });
  const item = list.find((x) => x.reason === mark);
  assert(!!item && !!item.phone_hash, '黑名单手机号哈希入库且不存明文');
  const removed = await api(`/admin/blacklist/${item.id}`, { method: 'DELETE', token });
  assert(removed.ok === true, '移除黑名单');

  const tpl = await api('/admin/notification-templates', {
    method: 'PUT', token,
    body: { channelType: 'all', code: `ops_${Date.now()}`, content: '你好 {{name}}', enabled: true },
  });
  assert(tpl.ok === true, '保存通知模板');
  const tpls = await api('/admin/notification-templates', { token });
  assert(tpls.some((t) => t.content === '你好 {{name}}'), '通知模板可查询');
  assert(tpls.some((t) => t.code === 'invitation_created'), '默认模板已种子化');
  assert(tpls.some((t) => t.code === 'invitation_created' && t.content === '您有一条新的访客邀约：{{visitorName}}，事由 {{reason}}，时间 {{startTime}} ~ {{endTime}}。'), '默认通知模板中文编码正确');

  const channelTest = await api('/admin/channels/test', {
    method: 'POST', token, body: { channelType: 'dingtalk' },
  });
  assert(['stub', 'real'].includes(channelTest.mode), '渠道连通性测试返回结果');

  const cred = await api('/admin/open-api-credentials', { method: 'POST', token });
  assert(!!cred.appKey && !!cred.appSecret, '创建开放接口密钥并返回一次性密钥');
  const creds = await api('/admin/open-api-credentials', { token });
  assert(creds.some((c) => c.app_key === cred.appKey), '开放接口密钥列表可用');

  const requestPath = '/open/v1/visits';
  const signPath = '/api/v1/open/v1/visits';
  const timestamp = String(Date.now());
  const nonce = crypto.randomBytes(8).toString('hex');
  const headers = {
    'X-App-Key': cred.appKey,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': sign(cred.appSecret, 'GET', signPath, timestamp, nonce, {}),
  };
  const unsigned = await raw(requestPath);
  assert(unsigned.status === 401, '开放接口无签名被拒');
  const signed = await raw(requestPath, { headers });
  assert(signed.status === 200 && signed.code === 0 && Array.isArray(signed.data), '签名后的开放接口调用成功');
  const replay = await raw(requestPath, { headers });
  assert(replay.status === 401, '开放接口重放请求被拒');

  const invRequestPath = '/open/v1/invitations';
  const invSignPath = '/api/v1/open/v1/invitations';
  const invBody = {
    visitorName: 'OpenApiVisitor', visitorPhone: '13700007777',
    reason: 'operations-test', startTime: new Date(Date.now() - 60000).toISOString(),
    endTime: new Date(Date.now() + 3600000).toISOString(),
  };
  const invTs = String(Date.now());
  const invNonce = crypto.randomBytes(8).toString('hex');
  const created = await raw(invRequestPath, {
    method: 'POST', body: invBody,
    headers: {
      'X-App-Key': cred.appKey, 'X-Timestamp': invTs, 'X-Nonce': invNonce,
      'X-Signature': sign(cred.appSecret, 'POST', invSignPath, invTs, invNonce, invBody),
    },
  });
  assert([200, 201].includes(created.status) && created.code === 0 && created.data.id, '开放接口创建邀约成功');

  const logs = await api('/admin/operation-logs', { token });
  const actions = logs.map((l) => l.action);
  assert(actions.includes('blacklist.create'), '黑名单操作有审计日志');
  assert(actions.includes('notification_template.save'), '模板操作有审计日志');
  assert(actions.includes('open_api.call'), '开放接口调用有审计日志');
  assert(actions.includes('open_api.invitation.create'), '开放接口创建邀约有审计日志');

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'visitorlink',
    charset: 'utf8mb4',
  });
  try {
    const [devices] = await conn.execute(
      'SELECT id, name FROM device WHERE id IN (?, ?, ?, ?)',
      ['MINI-GATE-01', 'MINI-GATE-02', 'WEB-VERIFY-01', 'WEB-VERIFY-02'],
    );
    assert(devices.length === 4 && devices.every((d) => ['小程序核验端', '网页核验终端'].includes(d.name)), '种子设备名称编码正确');
  } finally {
    await conn.end();
  }

  console.log('\n第三阶段运营回归全部通过');
})().catch((e) => { console.error(e.message); process.exit(1); });
