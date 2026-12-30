/**
 * 五项验收能力回归：node scripts/acceptance-test.js
 * 覆盖：平台开通/配置租户与租户管理员、员工权限配置、按权限操作、静态码预约闭环、门岗核验预约信息
 */
const BASE = process.env.BASE || 'http://localhost:3000';
const crypto = require('crypto');
let passed = 0;
const failures = [];

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data; try { data = await res.json(); } catch { data = {}; }
  return { status: res.status, ...data };
}
function check(name, cond, detail) {
  if (cond) { console.log('PASS:', name); passed++; }
  else { console.error('FAIL:', name, detail || ''); failures.push(name); }
}
const denied = (r) => r.status >= 400 || (r.code !== undefined && r.code !== 0) || r.data?.pass === false;

(async () => {
  const pl = await api('/api/v1/platform/auth/login', { method: 'POST', body: { username: 'admin', password: 'VisitorLink@2026!' } });
  check('平台管理员登录成功', pl.code === 0 && !!pl.data?.token, JSON.stringify(pl));
  const pt = pl.data?.token;
  if (!pt) throw new Error('平台登录失败，无法继续');

  // ===== 1. 平台开通/配置租户与租户管理员 =====
  const code = 'accept_' + String(Date.now()).slice(-6);
  const adminPhone = '139' + String(Date.now()).slice(-8);
  const created = await api('/api/v1/platform/tenants', { method: 'POST', token: pt, body: {
    name: '验收测试学校', shortName: '验收校', code, domain: 'accept.test.edu',
    brandColor: '#2563EB', welcomeText: '验收欢迎语',
    admin: { name: '验收管理员', phone: adminPhone, password: 'Admin@123456' },
  } });
  check('平台开通租户并同时创建租户管理员', created.code === 0 && created.data?.id && created.data?.adminCreated === true, JSON.stringify(created));
  const tid = created.data?.id;
  if (!tid) throw new Error('创建租户失败');

  const tenAdmins = await api(`/api/v1/platform/tenants/${tid}/admins`, { token: pt });
  check('平台可查询租户管理员账号', tenAdmins.code === 0 && tenAdmins.data?.some((x) => x.phone === adminPhone && x.name === '验收管理员'), JSON.stringify(tenAdmins));

  const edited = await api(`/api/v1/platform/tenants/${tid}`, { method: 'PUT', token: pt, body: {
    name: '验收测试学校（已改名）', welcomeText: '新欢迎语', expireAt: '2027-12-31T00:00',
  } });
  const tenantList = await api('/api/v1/platform/tenants', { token: pt });
  check('平台可编辑租户基本信息', edited.code === 0 && tenantList.data?.some((t) => t.id === tid && t.name.includes('已改名') && t.welcome_text === '新欢迎语'), JSON.stringify(edited));

  const reset = await api(`/api/v1/platform/tenants/${tid}/admin/reset-password`, { method: 'POST', token: pt, body: { phone: adminPhone, password: 'NewPass@123456' } });
  check('平台可重置租户管理员密码', reset.code === 0, JSON.stringify(reset));
  const tAdminLogin = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: code, phone: adminPhone, password: 'NewPass@123456' } });
  check('新租户管理员可用重置后密码登录', tAdminLogin.code === 0 && tAdminLogin.data?.user?.role === 3, JSON.stringify(tAdminLogin));
  const ta = tAdminLogin.data?.token;

  const initCodes = await api('/api/v1/admin/entry-codes', { token: ta });
  const initRules = await api('/api/v1/admin/rules', { token: ta });
  const initDevices = await api('/api/v1/admin/verify-devices', { token: ta });
  check('新租户自动初始化规则/码物料/核验设备', initCodes.code === 0 && initCodes.data.length >= 2 && initRules.code === 0 && initDevices.data?.length >= 1, JSON.stringify({ codes: initCodes.data?.length, devices: initDevices.data?.length }));

  // ===== 2. 员工权限配置（角色 + 人员单独授权） =====
  const staffPhone = '138' + String(Date.now()).slice(-8);
  const staff = await api('/api/v1/admin/persons', { method: 'POST', token: ta, body: { name: '验收老师', phone: staffPhone, role: 1, password: 'Teacher@123456' } });
  check('租户管理员可开通员工账号', staff.code === 0 && !!staff.data?.id, JSON.stringify(staff));
  const staffId = staff.data?.id;
  const staffLogin = await api('/api/v1/auth/employee-login', { method: 'POST', body: { tenantCode: code, phone: staffPhone, password: 'Teacher@123456' } });
  const st = staffLogin.data?.token;
  check('员工可登录', staffLogin.code === 0 && !!st, JSON.stringify(staffLogin));

  const perms = await api('/api/v1/admin/permissions', { token: ta });
  check('权限目录与角色默认授权可读取', perms.code === 0 && perms.data?.catalog?.length === 7 && perms.data?.grants?.length >= 11, JSON.stringify({ catalog: perms.data?.catalog?.length, grants: perms.data?.grants?.length }));

  const grant = await api(`/api/v1/admin/permissions/persons/${staffId}`, { method: 'PUT', token: ta, body: { permissions: ['invite.create', 'invite.approve', 'pass.verify', 'log.query'] } });
  check('可为员工单独授予审批与核验权限', grant.code === 0, JSON.stringify(grant));
  const staffCanApprove = await api('/api/v1/approvals/pending', { token: st });
  const staffCanVerifyDevices = await api('/api/v1/admin/verify-devices', { token: st });
  check('授权后员工可见审批待办与核验设备', staffCanApprove.code === 0 && staffCanVerifyDevices.code === 0, JSON.stringify({ a: staffCanApprove.code, d: staffCanVerifyDevices.code }));

  const revoke = await api(`/api/v1/admin/permissions/persons/${staffId}`, { method: 'PUT', token: ta, body: { permissions: ['invite.create'] } });
  const staffDeniedApprove = await api('/api/v1/approvals/pending', { token: st });
  const staffDeniedConfig = await api('/api/v1/admin/branding', { token: st });
  check('收回权限后员工不可审批/配置', revoke.code === 0 && denied(staffDeniedApprove) && denied(staffDeniedConfig), JSON.stringify({ a: staffDeniedApprove.code, c: staffDeniedConfig.code }));

  const roleUpdate = await api('/api/v1/admin/permissions/roles/4', { method: 'PUT', token: ta, body: { permissions: ['pass.verify', 'log.query'] } });
  check('可按角色配置默认权限', roleUpdate.code === 0, JSON.stringify(roleUpdate));
  await api('/api/v1/admin/permissions/roles/4', { method: 'PUT', token: ta, body: { permissions: ['invite.approve', 'pass.verify', 'log.query'] } });

  // ===== 3 & 4. 静态二维码预约闭环 + 访客动态码 =====
  const qr = await api(`/api/v1/admin/entry-codes/${initCodes.data.find((c) => c.code_type === 2).id}/qrcode`, { token: ta });
  check('后台可生成静态入口码二维码图片', qr.code === 0 && String(qr.data?.qrDataUrl || '').startsWith('data:image/png;base64,') && qr.data?.url.includes('scene='), JSON.stringify({ code: qr.code, hasImg: !!qr.data?.qrDataUrl }));
  const resolved = await api(`/api/v1/public/resolve-entry?scene=${encodeURIComponent(qr.data.scene)}`);
  check('免登录解析静态码得到租户与 sceneId', resolved.code === 0 && resolved.data?.tenant?.code === code && resolved.data?.sceneId === 'gate' && resolved.data?.entryType === 'visitor', JSON.stringify(resolved));

  const staffQr = await api(`/api/v1/admin/entry-codes/${initCodes.data.find((c) => c.code_type === 1).id}/qrcode`, { token: ta });
  check('固定邀约码生成员工扫码入口二维码', staffQr.code === 0 && staffQr.data?.entryType === 'invite' && staffQr.data?.audience === 'employee' && staffQr.data?.url.includes('#/staff/entry?scene='), JSON.stringify({ code: staffQr.code, route: staffQr.data?.route }));
  const staffResolved = await api(`/api/v1/public/resolve-entry?scene=${encodeURIComponent(staffQr.data.scene)}`);
  check('免登录解析固定邀约码得到员工入口与租户', staffResolved.code === 0 && staffResolved.data?.entryType === 'invite' && staffResolved.data?.audience === 'employee' && staffResolved.data?.tenant?.code === code && staffResolved.data?.sceneId === 'default', JSON.stringify(staffResolved));
  const crossType = Buffer.from(Buffer.from(qr.data.scene, 'base64url').toString('utf8').replace(/^visitor:/, 'invite:')).toString('base64url');
  const tampered = await api(`/api/v1/public/resolve-entry?scene=${encodeURIComponent(crossType)}`);
  check('篡改入口码类型无法通过签名校验', denied(tampered), JSON.stringify(tampered));
  const staffMyPerms = await api('/api/v1/admin/my-permissions', { token: st });
  check('员工扫码登录后可读取生效权限决定入口', staffMyPerms.code === 0 && staffMyPerms.data.includes('invite.create') && !staffMyPerms.data.includes('invite.approve'), JSON.stringify(staffMyPerms));

  const vPhone = '137' + String(Date.now()).slice(-8);
  const vCode = await api('/api/v1/auth/visitor-code', { method: 'POST', body: { tenantCode: code, phone: vPhone } });
  check('访客可获取手机号验证码', vCode.code === 0 && !!vCode.data?.demoCode, JSON.stringify(vCode));
  const vLogin = await api('/api/v1/auth/visitor-login', { method: 'POST', body: { tenantCode: code, phone: vPhone, code: vCode.data.demoCode } });
  const vt = vLogin.data?.token;
  check('访客验证码登录签发访客身份', vLogin.code === 0 && vLogin.data?.user?.role === 2, JSON.stringify(vLogin));

  const staffImpersonate = await api('/api/v1/auth/wx-login', { method: 'POST', body: { tenantCode: code, phone: adminPhone } });
  check('wx-login 不可免密冒充租户管理员', denied(staffImpersonate), JSON.stringify(staffImpersonate));

  // 管理员将自助登记规则设为免审批，验证访客自助登记 → 查询 → 动态码全链路
  await api('/api/v1/admin/rules', { method: 'PUT', token: ta, body: { self_register_need_approval: 0, need_approval: 0 } });
  const selfReg = await api('/api/v1/visits/self-register', { method: 'POST', token: vt, body: {
    visitorName: '验收访客', visitorPhone: vPhone, reason: '验收来访', sceneId: resolved.data.sceneId,
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString(),
  } });
  check('访客可自助预约登记', selfReg.code === 0 && selfReg.data?.source === 2 && selfReg.data?.status === 2, JSON.stringify(selfReg));
  const myVisits = await api('/api/v1/invitations/invited', { token: vt });
  check('访客可查询预约情况', myVisits.code === 0 && myVisits.data?.some((i) => i.id === selfReg.data?.id), JSON.stringify(myVisits.data?.length));
  const pass = await api(`/api/v1/passes/current?invitationId=${selfReg.data.id}`, { token: vt });
  check('访客可点击详情出示动态二维码与数字码', pass.code === 0 && !!pass.data?.token && /^\d{6}$/.test(pass.data?.digitalCode), JSON.stringify({ code: pass.code }));

  // ===== 5. 门岗 H5 扫码核验并显示预约信息 =====
  const gatePhone = '136' + String(Date.now()).slice(-8);
  const gatePerson = await api('/api/v1/admin/persons', { method: 'POST', token: ta, body: { name: '验收门岗', phone: gatePhone, role: 4, password: 'Admin@123456' } });
  const gateLogin = await api('/api/v1/auth/admin-login', { method: 'POST', body: { tenantCode: code, phone: gatePhone, password: 'Admin@123456' } });
  const gt = gateLogin.data?.token;
  check('门岗账号可登录核验端', gatePerson.code === 0 && gateLogin.code === 0 && gateLogin.data?.user?.role === 4, JSON.stringify(gateLogin));
  const dev = initDevices.data.find((d) => d.id.startsWith('WEB-VERIFY-'));
  const verify = await api('/api/v1/device/verify', { method: 'POST', token: gt, body: { token: pass.data.token, deviceId: dev.id, method: 1 } });
  const ap = verify.data?.appointment;
  check('门岗扫码核验放行', verify.code === 0 && verify.data?.pass === true, JSON.stringify(verify));
  check('核验结果包含完整预约信息', !!ap && ap.code === selfReg.data.code && ap.visitorName === '验收访客' && ap.visitorPhone === vPhone && ap.reason === '验收来访' && !!ap.startTime && !!ap.endTime && !!ap.deviceName, JSON.stringify(ap));

  // ===== 多级审批顺序与动态审批人 =====
  await api('/api/v1/admin/rules', { method: 'PUT', token: ta, body: { need_approval: 1, self_register_need_approval: 1 } });
  const special = await api('/api/v1/invitations', { method: 'POST', token: st, body: {
    visitorName: '特殊访客', visitorPhone: '135' + String(Date.now()).slice(-8), visitorCount: 99, reason: '超限团体来访',
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString(),
  } });
  check('特殊申请自动升级多级审批', special.code === 0 && special.data?.is_special === 1 && special.data?.status === 1, JSON.stringify(special));
  const todos = await api('/api/v1/approvals/pending', { token: ta });
  const levels = todos.data?.filter((x) => x.invitation_id === special.data?.id).sort((a, b) => a.level - b.level);
  check('多级审批待办按级别生成', levels?.length === 2 && levels[0].level === 1 && levels[1].level === 2, JSON.stringify(levels));
  const outOfOrder = await api(`/api/v1/approvals/${levels[1].id}/approve`, { method: 'POST', token: ta, body: {} });
  check('跳级审批被拒绝', denied(outOfOrder), JSON.stringify(outOfOrder));
  const l1 = await api(`/api/v1/approvals/${levels[0].id}/approve`, { method: 'POST', token: ta, body: {} });
  check('一级通过后仍维持待审批', l1.code === 0 && l1.data?.status === 1, JSON.stringify(l1));
  const l2 = await api(`/api/v1/approvals/${levels[1].id}/approve`, { method: 'POST', token: ta, body: {} });
  check('全部级别通过后邀约待生效', l2.code === 0 && l2.data?.status === 2, JSON.stringify(l2));
  const approverRows = await api('/api/v1/admin/operation-logs', { token: ta });
  check('审批动作写入审计日志', approverRows.code === 0 && approverRows.data?.some((x) => x.action === 'approval.approved'), '');

  // ===== 离线核验闭环（签名离线码 → 预同步 → 本地验签 → 补传核销 → 撤销拦截） =====
  const off = await api('/api/v1/passes/offline', { method: 'POST', token: vt, body: { invitationId: selfReg.data.id } });
  check('访客可获取 RSA 签名的离线通行码', off.code === 0 && !!off.data?.token && /^\d{6}$/.test(off.data?.digitalCode) && !!off.data?.publicKey, JSON.stringify({ code: off.code }));
  const [b64, sig] = String(off.data?.token || '').split('.');
  const payloadStr = Buffer.from(b64 || '', 'base64url').toString('utf8');
  let payload = null;
  try { payload = JSON.parse(payloadStr); } catch {}
  const signedOk = !!payload && crypto.createVerify('SHA256').update(payloadStr).verify(off.data.publicKey, sig, 'base64url');
  check('离线码签名可被门岗公钥离线验真', signedOk && payload.nonce === off.data.nonce && payload.code === selfReg.data.code, JSON.stringify({ signedOk, nonce: payload?.nonce }));

  const sync = await api('/api/v1/device/offline-sync', { method: 'POST', token: gt, body: { deviceId: dev.id } });
  check('门岗预同步离线包（公钥/有效码/撤销与黑名单快照）', sync.code === 0 && sync.data?.publicKey === off.data.publicKey && sync.data?.active?.some((x) => x.nonce === off.data.nonce) && Array.isArray(sync.data?.revokedNonces), JSON.stringify({ code: sync.code, active: sync.data?.active?.length }));

  const up = await api('/api/v1/device/offline-upload', { method: 'POST', token: gt, body: {
    deviceId: dev.id, logs: [{ nonce: off.data.nonce, result: 'pass', clientTime: Date.now(), method: 1 }],
  } });
  check('离线核验日志补传成功并核销凭证', up.code === 0 && up.data?.accepted === 1 && up.data?.conflicts?.length === 0, JSON.stringify(up));
  const gateLogs = await api('/api/v1/admin/logs', { token: ta });
  check('离线补传写入通行台账（method=3）', gateLogs.code === 0 && gateLogs.data?.some((l) => l.device_id === dev.id && l.method === 3 && l.result === 1), '');

  const dup = await api('/api/v1/device/offline-upload', { method: 'POST', token: gt, body: {
    deviceId: dev.id, logs: [{ nonce: off.data.nonce, result: 'pass', clientTime: Date.now(), method: 1 }],
  } });
  check('重复补传被识别为已核销冲突', dup.code === 0 && dup.data?.conflicts?.some((c) => c.code === 'already_used'), JSON.stringify(dup));

  const normalInv = await api('/api/v1/invitations', { method: 'POST', token: st, body: {
    visitorName: '离线撤销访客', visitorPhone: '134' + String(Date.now()).slice(-8), reason: 'offline-revoke',
    needApproval: false, visitorCount: 1,
    startTime: new Date(Date.now() - 60000).toISOString(), endTime: new Date(Date.now() + 3600000).toISOString(),
  } });
  const off2 = await api('/api/v1/passes/offline', { method: 'POST', token: st, body: { invitationId: normalInv.data?.id } });
  const cancel = await api(`/api/v1/invitations/${normalInv.data?.id}/cancel`, { method: 'POST', token: st, body: {} });
  const up2 = await api('/api/v1/device/offline-upload', { method: 'POST', token: gt, body: {
    deviceId: dev.id, logs: [{ nonce: off2.data?.nonce, result: 'pass', clientTime: Date.now(), method: 2 }],
  } });
  check('邀约取消后离线码补传被拦截（revoked）', off2.code === 0 && cancel.code === 0 && up2.data?.conflicts?.some((c) => c.code === 'revoked'), JSON.stringify(up2));
  const offSpecial = await api('/api/v1/passes/offline', { method: 'POST', token: st, body: { invitationId: special.data.id } });
  check('特殊申请不支持离线码（强制联网核验）', denied(offSpecial), JSON.stringify(offSpecial));

  console.log(`\n五项验收回归：${passed} 通过 / ${failures.length} 失败`);
  if (failures.length) { console.error('失败项：', failures.join('；')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
