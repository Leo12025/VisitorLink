<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from './api';

type LoginMode = 'employee' | 'tenant' | 'platform';
const token = ref(localStorage.getItem('vl_token') || '');
const employeeToken = ref(localStorage.getItem('vl_employee_token') || '');
const platformToken = ref(localStorage.getItem('vl_platform_token') || '');
const savedMode = localStorage.getItem('vl_login_mode');
const loginMode = ref<LoginMode>(savedMode === 'platform' || savedMode === 'employee' ? savedMode : 'tenant');
const login = ref({ tenantCode: 'shiyan', phone: '13800000001', password: 'Admin@123456' });
const employeeLogin = ref({ tenantCode: 'shiyan', phone: '13800000002', password: 'Teacher@123456' });
const platformLogin = ref({ username: 'admin', password: 'VisitorLink@2026!' });
const tenantBrand = ref<any>(null);
const linkedTenantCode = ref('');
const tenantOptions = ref<any[]>([]);
const myPermissions = ref<string[]>([]);
const tenantForm = ref<any>({ id: null, name: '', shortName: '', code: '', domain: '', wxAppid: '', logoUrl: '', brandColor: '#14B8A6', welcomeText: '', planId: null, expireAt: '', status: 1, adminName: '', adminPhone: '', adminPassword: '' });
const tenantAdmins = ref<any[]>([]);
const tenantMsg = ref('');
const permissionData = ref<any>({ catalog: [], roleDefaults: {}, grants: [] });
const rolePermForm = ref<any>({ role: 1, permissions: [] });
const personPermForm = ref<any>({ personId: null, permissions: [] });
const qrMap = ref<Record<string, any>>({});
const menu = ref(loginMode.value === 'platform' ? 'tenants' : (loginMode.value === 'employee' ? 'employee-invitations' : 'dashboard'));
const dashboard = ref<any>({});
const invitations = ref<any[]>([]);
const approvals = ref<any[]>([]);
const codes = ref<any[]>([]);
const logs = ref<any[]>([]);
const rules = ref<any>({});
const channels = ref<any[]>([]);
const tenants = ref<any[]>([]);
const blacklist = ref<any[]>([]);
const templates = ref<any[]>([]);
const openCredentials = ref<any[]>([]);
const operationLogs = ref<any[]>([]);
const platformAudit = ref<any[]>([]);
const smsForm = ref<any>({ provider: 'stub', enabled: false, endpoint: '', appKey: '', appSecret: '', signName: '访客通', templateCode: 'visitor_login_code', cooldownSec: 60, maxPerWindow: 5, windowMinutes: 10, hasSecret: false });
const smsTestPhone = ref('');
const smsMsg = ref('');
const persons = ref<any[]>([]);
const brandingForm = ref<any>({ code: '', name: '', shortName: '', logoUrl: '', brandColor: '#14B8A6', welcomeText: '' });
const brandingMsg = ref('');
const personForm = ref<any>({ name: '', phone: '', role: 1, password: '', status: 1 });
const personPermissions = ref<string[]>([]);
const personEditId = ref<number | null>(null);
const personMsg = ref('');
const myInvitations = ref<any[]>([]);
const employeeScene = ref('');
const employeeMsg = ref('');
const adminCreateMsg = ref('');
const employeeForm = ref<any>({ visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true });
const adminInviteForm = ref<any>({ visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true });
const channelForm = ref({
  channelType: 'dingtalk', corpId: '', appKey: '', appSecret: '', agentId: '',
  approvalProcessCode: '', approvalTemplateId: '', callbackSecret: '',
  approvalEnabled: true, notifyEnabled: true,
});
const newCode = ref({ sceneId: '', sceneName: '' });
const blackForm = ref({ phone: '', personId: '', reason: '' });
const templateForm = ref({ channelType: 'all', code: 'invitation_created', content: '', enabled: true });

const tenantMenus = [
  { key: 'dashboard', label: '概览', icon: '📊', perm: 'invite.proxy' },
  { key: 'persons', label: '人员管理', icon: '👥', perm: 'person.manage' },
  { key: 'permissions', label: '权限配置', icon: '🛡️', perm: 'person.manage' },
  { key: 'branding', label: '租户品牌', icon: '🎨', perm: 'tenant.config' },
  { key: 'invitations', label: '邀约与登记', icon: '📋', perm: 'invite.proxy' },
  { key: 'approvals', label: '审批待办', icon: '✅', perm: 'invite.approve' },
  { key: 'codes', label: '码物料', icon: '🔳', perm: 'tenant.config' },
  { key: 'channels', label: '渠道对接', icon: '🔗', perm: 'tenant.config' },
  { key: 'rules', label: '规则配置', icon: '⚙️', perm: 'tenant.config' },
  { key: 'logs', label: '通行台账', icon: '📖', perm: 'log.query' },
  { key: 'blacklist', label: '黑名单', icon: '⛔', perm: 'tenant.config' },
  { key: 'templates', label: '通知模板', icon: '💬', perm: 'tenant.config' },
  { key: 'openapi', label: '开放接口', icon: '🔑', perm: 'tenant.config' },
  { key: 'audit', label: '操作审计', icon: '🧾', perm: 'tenant.config' },
];
const employeeMenus = [
  { key: 'employee-invitations', label: '我的邀约', icon: '📋' },
  { key: 'employee-new', label: '发起邀约', icon: '➕' },
];
const platformMenus = [
  { key: 'tenants', label: '租户管理', icon: '🏫' },
  { key: 'sms-config', label: '短信配置', icon: '📱' },
  { key: 'platform-audit', label: '跨租户审计', icon: '🧾' },
];
const activeMenus = computed(() => {
  if (loginMode.value === 'platform') return platformMenus;
  if (loginMode.value === 'employee') return employeeMenus;
  return tenantMenus.filter((m) => !myPermissions.value.length || myPermissions.value.includes(m.perm));
});
const title = computed(() => activeMenus.value.find((m) => m.key === menu.value)?.label || '');
const loggedIn = computed(() => loginMode.value === 'platform'
  ? !!platformToken.value
  : (loginMode.value === 'employee' ? !!employeeToken.value : !!token.value));
const identityLabel = computed(() => loginMode.value === 'platform'
  ? '平台管理员'
  : (loginMode.value === 'employee' ? '教职工' : '租户管理员'));
const scopeText = computed(() => loginMode.value === 'platform'
  ? '全局范围：管理租户开通/配置、租户管理员、短信配置与跨租户审计，不查看校内业务数据'
  : (loginMode.value === 'employee'
    ? '个人范围：仅发起、查看、撤销本人邀约；不可审批或查看全校数据'
    : '本校能力：邀约、审批、核验、码物料、渠道、规则与运营配置；不可审批本人发起的邀约'));

const activeTenantBrand = computed(() => loginMode.value === 'platform' ? null : tenantBrand.value);
const brandColor = computed(() => activeTenantBrand.value?.brandColor || '#0f766e');
const loginLogoUrl = computed(() => activeTenantBrand.value?.logoUrl || '');
const loginInitials = computed(() => {
  const name = activeTenantBrand.value?.shortName || activeTenantBrand.value?.name || '';
  return name ? name.slice(0, 2) : '';
});
const loginTitle = computed(() => activeTenantBrand.value
  ? `${activeTenantBrand.value.name} · 访客通管理台`
  : '访客通 · 管理平台');
const loginSubtitle = computed(() => activeTenantBrand.value
  ? (activeTenantBrand.value.welcomeText || '已加载本校专属品牌与能力')
  : '请选择登录身份，租户与平台界面相互隔离');
const tenantCapabilities = computed(() => loginMode.value === 'employee'
  ? ['本人邀约', '专属码', '状态跟踪']
  : ['邀约管理', '审批通行', '码物料', '运营配置']);

async function load() {
  if (!token.value) return;
  try { myPermissions.value = await api.get('/admin/my-permissions'); } catch { myPermissions.value = []; }
  const jobs: Array<[string, () => Promise<any>, (v: any) => void]> = [
    ['dashboard', () => api.get('/admin/dashboard'), (v) => { dashboard.value = v; }],
    ['persons', () => api.get('/admin/persons'), (v) => { persons.value = v; }],
    ['branding', () => api.get('/admin/branding'), (v) => { brandingForm.value = v || {}; }],
    ['invitations', () => api.get('/admin/invitations'), (v) => { invitations.value = v; }],
    ['approvals', () => api.get('/approvals/pending'), (v) => { approvals.value = v; }],
    ['entry-codes', () => api.get('/admin/entry-codes'), (v) => { codes.value = v; }],
    ['logs', () => api.get('/admin/logs'), (v) => { logs.value = v; }],
    ['rules', () => api.get('/admin/rules'), (v) => { rules.value = v || {}; }],
    ['channels', () => api.get('/admin/channels'), (v) => { channels.value = v; }],
    ['blacklist', () => api.get('/admin/blacklist'), (v) => { blacklist.value = v; }],
    ['templates', () => api.get('/admin/notification-templates'), (v) => { templates.value = v; }],
    ['openapi', () => api.get('/admin/open-api-credentials'), (v) => { openCredentials.value = v; }],
    ['audit', () => api.get('/admin/operation-logs'), (v) => { operationLogs.value = v; }],
  ];
  for (const [key, run, apply] of jobs) {
    const perm = tenantMenus.find((m) => m.key === key)?.perm;
    if (perm && myPermissions.value.length && !myPermissions.value.includes(perm)) continue;
    try { apply(await run()); } catch (e: any) { console.warn(`[load] ${key} 加载失败：${e.message}`); }
  }
  if (myPermissions.value.includes('person.manage')) await loadPermissions();
}
async function loadPlatform() {
  if (!platformToken.value) { tenants.value = []; platformAudit.value = []; tenantAdmins.value = []; return; }
  const [t, auditRows] = await Promise.all([
    api.get('/platform/tenants'), api.get('/platform/audit'),
  ]);
  tenants.value = t; platformAudit.value = auditRows;
  try { smsForm.value = await api.get('/platform/sms-config'); } catch { /* ignore */ }
}
async function saveSmsConfig() {
  smsMsg.value = '';
  try {
    smsForm.value = await api.put('/platform/sms-config', {
      provider: smsForm.value.provider, enabled: smsForm.value.enabled,
      endpoint: smsForm.value.endpoint, appKey: smsForm.value.appKey,
      appSecret: smsForm.value.appSecret || undefined,
      signName: smsForm.value.signName, templateCode: smsForm.value.templateCode,
      cooldownSec: smsForm.value.cooldownSec, maxPerWindow: smsForm.value.maxPerWindow,
      windowMinutes: smsForm.value.windowMinutes,
    });
    ElMessage.success('短信配置已保存');
  } catch (e: any) { smsMsg.value = e.message; }
}
async function testSmsConfig() {
  smsMsg.value = '';
  try {
    const r = await api.post('/platform/sms-config/test', { phone: smsTestPhone.value });
    smsMsg.value = r.mode === 'stub' ? `桩模式：未真正发送，演示码 ${r.demoCode || ''}` : '短信网关调用成功';
  } catch (e: any) { smsMsg.value = e.message; }
}
async function loadTenants() { await loadPlatform(); }
async function loadEmployee() {
  if (!employeeToken.value) { myInvitations.value = []; return; }
  try { myInvitations.value = await api.get('/invitations/mine'); }
  catch (e: any) { ElMessage.error(e.message); }
}

function switchLoginMode(mode: LoginMode) {
  loginMode.value = mode;
  localStorage.setItem('vl_login_mode', mode);
  menu.value = mode === 'platform' ? 'tenants' : (mode === 'employee' ? 'employee-invitations' : 'dashboard');
}

async function loadTenantBrand(code: string) {
  try {
    tenantBrand.value = await api.get(`/public/tenant-brand?tenantCode=${encodeURIComponent(code)}`);
  } catch {
    tenantBrand.value = null;
  }
}

async function loadTenantOptions(keyword = '') {
  try {
    const rows: any[] = await api.get(`/public/tenants?keyword=${encodeURIComponent(keyword)}`);
    tenantOptions.value = rows.map((t) => ({
      value: t.code,
      label: `${t.name}（${t.code}）`,
      name: t.name,
      logoUrl: t.logoUrl || '',
      brandColor: t.brandColor || '#0f766e',
    }));
  } catch {
    tenantOptions.value = [];
  }
}

function queryTenantSuggestions(queryString: string, cb: (options: any[]) => void) {
  void loadTenantOptions(queryString).then(() => cb(tenantOptions.value));
}

function rememberTenantCode(code: string) {
  const normalized = (code || '').trim();
  if (!normalized) { tenantBrand.value = null; return; }
  localStorage.setItem('vl_last_tenant_code', normalized);
  void loadTenantBrand(normalized);
}

function selectTenant(item: any) {
  const code = (item?.value || '').trim();
  if (!code) return;
  login.value.tenantCode = code;
  employeeLogin.value.tenantCode = code;
  rememberTenantCode(code);
}

function applyLinkedTenant() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const code = (params.get('tenantCode') || params.get('tenant') || params.get('school') || params.get('code') || '').trim();
  if (!code) return;
  linkedTenantCode.value = code;
  login.value.tenantCode = code;
  employeeLogin.value.tenantCode = code;
  switchLoginMode('tenant');
  rememberTenantCode(code);
}

onMounted(async () => {
  if (!loggedIn.value) {
    applyLinkedTenant();
    if (!linkedTenantCode.value) {
      const last = localStorage.getItem('vl_last_tenant_code');
      if (last) {
        login.value.tenantCode = last;
        employeeLogin.value.tenantCode = last;
        void loadTenantBrand(last);
      }
    }
  }
  void loadTenantOptions();
  if (loginMode.value === 'platform') { if (platformToken.value) await loadPlatform(); }
  else if (loginMode.value === 'employee') { if (employeeToken.value) await loadEmployee(); }
  else if (token.value) await load();
});

async function doLogin() {
  try {
    const r = await api.post('/auth/admin-login', login.value);
    token.value = r.token; localStorage.setItem('vl_token', r.token);
    switchLoginMode('tenant');
    ElMessage.success('租户管理员登录成功'); await load();
  } catch (e: any) { ElMessage.error(e.message); }
}
async function doEmployeeLogin() {
  try {
    const r = await api.post('/auth/employee-login', employeeLogin.value);
    employeeToken.value = r.token; localStorage.setItem('vl_employee_token', r.token);
    switchLoginMode('employee');
    ElMessage.success(`欢迎，${r.user.name}`); await loadEmployee();
  } catch (e: any) { ElMessage.error(e.message); }
}
function logout() {
  if (loginMode.value === 'platform') {
    platformToken.value = ''; localStorage.removeItem('vl_platform_token'); menu.value = 'tenants';
  } else if (loginMode.value === 'employee') {
    employeeToken.value = ''; localStorage.removeItem('vl_employee_token'); menu.value = 'employee-invitations';
  } else {
    token.value = ''; localStorage.removeItem('vl_token'); menu.value = 'dashboard';
  }
  applyLinkedTenant();
  if (!linkedTenantCode.value) {
    const brandCode = login.value.tenantCode || localStorage.getItem('vl_last_tenant_code') || '';
    if (brandCode) void loadTenantBrand(brandCode);
  }
}
async function doPlatformLogin() {
  try {
    const r = await api.post('/platform/auth/login', platformLogin.value);
    platformToken.value = r.token; localStorage.setItem('vl_platform_token', r.token);
    switchLoginMode('platform');
    ElMessage.success('平台管理员登录成功'); menu.value = 'tenants'; await loadPlatform();
  } catch (e: any) { ElMessage.error(e.message); }
}

async function approve(id: number) { await api.post(`/approvals/${id}/approve`, {}); ElMessage.success('已通过'); await load(); }
async function reject(id: number) { await api.post(`/approvals/${id}/reject`, { comment: '不合适' }); ElMessage.success('已驳回'); await load(); }
async function resetCode(id: number) { await api.post(`/admin/entry-codes/${id}/reset`, {}); ElMessage.success('已重置，旧码失效'); await load(); }
async function addCode() { await api.post('/admin/entry-codes', newCode.value); newCode.value = { sceneId: '', sceneName: '' }; ElMessage.success('已新增访客码'); await load(); }
async function saveRules() { await api.put('/admin/rules', rules.value); ElMessage.success('规则已保存'); }
async function saveChannel() { await api.put('/admin/channels', channelForm.value); ElMessage.success('渠道凭据已保存'); await load(); }
async function testChannel() {
  const r = await api.post('/admin/channels/test', { channelType: channelForm.value.channelType });
  ElMessage.success(`${r.mode === 'real' ? '真实渠道' : '桩模式'}：${r.message}`);
}
async function addBlacklist() { await api.post('/admin/blacklist', blackForm.value); blackForm.value = { phone: '', personId: '', reason: '' }; ElMessage.success('已加入黑名单'); await load(); }
async function removeBlacklist(id: number) { await api.delete(`/admin/blacklist/${id}`); ElMessage.success('已移出黑名单'); await load(); }
async function saveTemplate() { await api.put('/admin/notification-templates', templateForm.value); ElMessage.success('模板已保存'); await load(); }
async function toggleTemplate(id: number) { await api.post(`/admin/notification-templates/${id}/toggle`, {}); await load(); }

function resetPersonForm() {
  personEditId.value = null;
  personForm.value = { name: '', phone: '', role: 1, password: '', status: 1 };
  personPermissions.value = [];
}
function editPerson(row: any) {
  personEditId.value = row.id;
  personForm.value = { name: row.name, phone: row.phone, role: row.role, password: '', status: row.status };
  personPermissions.value = grantsFor(2, row.id);
  personMsg.value = '';
}
async function savePerson() {
  personMsg.value = '';
  try {
    const payload: any = {
      name: personForm.value.name,
      phone: personForm.value.phone,
      role: Number(personForm.value.role),
      status: Number(personForm.value.status),
    };
    if (personPermissions.value.length || (personEditId.value && grantsFor(2, personEditId.value).length)) {
      payload.permissions = personPermissions.value;
    }
    if (personEditId.value) {
      await api.put(`/admin/persons/${personEditId.value}`, payload);
      ElMessage.success('人员信息已更新');
    } else {
      payload.password = personForm.value.password;
      await api.post('/admin/persons', payload);
      ElMessage.success('人员已新增');
    }
    resetPersonForm();
    await load();
  } catch (e: any) { personMsg.value = e.message; }
}
async function togglePersonStatus(row: any) {
  try {
    await api.post(`/admin/persons/${row.id}/status`, { status: row.status ? 0 : 1 });
    ElMessage.success(row.status ? '已停用' : '已启用');
    await load();
  } catch (e: any) { ElMessage.error(e.message); }
}
async function resetPersonPassword(row: any) {
  try {
    const { value } = await ElMessageBox.prompt(`为「${row.name}」设置新密码（至少 6 位）`, '重置密码', {
      inputType: 'password',
      inputPattern: /.{6,}/,
      inputErrorMessage: '密码至少 6 位',
    });
    await api.post(`/admin/persons/${row.id}/reset-password`, { password: value });
    ElMessage.success('密码已重置');
  } catch (e: any) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(e.message || '操作失败');
  }
}

async function saveBranding() {
  brandingMsg.value = '';
  try {
    await api.put('/admin/branding', {
      logoUrl: brandingForm.value.logoUrl,
      brandColor: brandingForm.value.brandColor,
      welcomeText: brandingForm.value.welcomeText,
    });
    ElMessage.success('租户品牌已保存');
    await load();
    if (brandingForm.value.code) await loadTenantBrand(brandingForm.value.code);
    await loadTenantOptions();
  } catch (e: any) { brandingMsg.value = e.message; }
}
async function createOpenCredential() {
  const r = await api.post('/admin/open-api-credentials', {});
  ElMessage.success(`密钥已创建，请立即保存：${r.appSecret}`);
  await load();
}
async function resetOpenCredential(id: number) {
  const r = await api.post(`/admin/open-api-credentials/${id}/reset`, {});
  ElMessage.success(`新密钥：${r.appSecret}`);
}
async function toggleOpenCredential(row: any) {
  await api.put(`/admin/open-api-credentials/${row.id}/status`, { enabled: row.enabled ? 0 : 1 });
  await load();
}
async function toggleTenant(t: any) { await api.put(`/platform/tenants/${t.id}/status`, { status: t.status ? 0 : 1 }); await loadTenants(); }
function resetTenantForm() {
  tenantForm.value = { id: null, name: '', shortName: '', code: '', domain: '', wxAppid: '', logoUrl: '', brandColor: '#14B8A6', welcomeText: '', planId: null, expireAt: '', status: 1, adminName: '', adminPhone: '', adminPassword: '' };
  tenantAdmins.value = [];
  tenantMsg.value = '';
}
async function editTenant(t: any) {
  tenantMsg.value = '';
  tenantForm.value = {
    id: t.id, name: t.name, shortName: t.short_name || t.name, code: t.code,
    domain: t.domain || '', wxAppid: t.wx_appid || '', logoUrl: t.logo_url || '',
    brandColor: t.brand_color || '#14B8A6', welcomeText: t.welcome_text || '',
    planId: t.plan_id || null, expireAt: t.expire_at ? String(t.expire_at).slice(0, 16) : '',
    status: t.status ? 1 : 0, adminName: '', adminPhone: '', adminPassword: '',
  };
  await loadTenantAdmins(t.id);
}
async function loadTenantAdmins(id: number) {
  try { tenantAdmins.value = await api.get(`/platform/tenants/${id}/admins`); }
  catch (e: any) { tenantMsg.value = e.message; }
}
async function saveTenant() {
  tenantMsg.value = '';
  try {
    const f = tenantForm.value;
    if (f.id) {
      await api.put(`/platform/tenants/${f.id}`, {
        name: f.name, shortName: f.shortName, code: f.code, domain: f.domain,
        wxAppid: f.wxAppid, logoUrl: f.logoUrl, brandColor: f.brandColor,
        welcomeText: f.welcomeText, planId: f.planId, expireAt: f.expireAt || null, status: f.status,
      });
      ElMessage.success('租户基本信息已更新');
    } else {
      if (!f.adminName || !f.adminPhone || f.adminPassword?.length < 6) {
        tenantMsg.value = '开通租户时必须填写租户管理员姓名、手机号与至少 6 位初始密码';
        return;
      }
      await api.post('/platform/tenants', {
        name: f.name, shortName: f.shortName, code: f.code, domain: f.domain,
        wxAppid: f.wxAppid, logoUrl: f.logoUrl, brandColor: f.brandColor,
        welcomeText: f.welcomeText, planId: f.planId, expireAt: f.expireAt || null,
        admin: { name: f.adminName, phone: f.adminPhone, password: f.adminPassword },
      });
      ElMessage.success('租户与租户管理员已开通');
      resetTenantForm();
    }
    await loadTenants();
  } catch (e: any) { tenantMsg.value = e.message; }
}
async function addTenantAdmin() {
  tenantMsg.value = '';
  try {
    const f = tenantForm.value;
    await api.post(`/platform/tenants/${f.id}/admin`, { name: f.adminName, phone: f.adminPhone, password: f.adminPassword });
    ElMessage.success('租户管理员已创建');
    f.adminName = ''; f.adminPhone = ''; f.adminPassword = '';
    await loadTenantAdmins(f.id);
  } catch (e: any) { tenantMsg.value = e.message; }
}
async function resetTenantAdminPassword(row: any) {
  try {
    const { value } = await ElMessageBox.prompt(`为「${row.name}」设置新密码（至少 6 位）`, '重置租户管理员密码', {
      inputType: 'password', inputPattern: /.{6,}/, inputErrorMessage: '密码至少 6 位',
    });
    await api.post(`/platform/tenants/${tenantForm.value.id}/admin/reset-password`, { personId: row.id, password: value });
    ElMessage.success('租户管理员密码已重置');
    await loadTenantAdmins(tenantForm.value.id);
  } catch (e: any) { if (e !== 'cancel' && e !== 'close') ElMessage.error(e.message || '操作失败'); }
}
async function loadPermissions() {
  try { permissionData.value = await api.get('/admin/permissions'); }
  catch (e: any) { console.warn(`[load] permissions 加载失败：${e.message}`); }
}
function grantsFor(targetType: number, targetId: number): string[] {
  return (permissionData.value.grants || [])
    .filter((g: any) => g.target_type === targetType && g.target_id === targetId && g.enabled === 1)
    .map((g: any) => g.permission_code);
}
function selectRolePermissions(role: number) {
  rolePermForm.value = { role, permissions: grantsFor(1, role) };
}
function selectPersonPermissions(personId: number) {
  personPermForm.value = { personId, permissions: grantsFor(2, personId) };
}
async function saveRolePermissions() {
  try {
    await api.put(`/admin/permissions/roles/${rolePermForm.value.role}`, { permissions: rolePermForm.value.permissions });
    ElMessage.success('角色权限已保存');
    await loadPermissions(); selectRolePermissions(rolePermForm.value.role);
  } catch (e: any) { ElMessage.error(e.message); }
}
async function savePersonPermissions() {
  try {
    await api.put(`/admin/permissions/persons/${personPermForm.value.personId}`, { permissions: personPermForm.value.permissions });
    ElMessage.success('人员权限已保存');
    await loadPermissions(); selectPersonPermissions(personPermForm.value.personId);
  } catch (e: any) { ElMessage.error(e.message); }
}
async function showQrcode(id: number) {
  try { qrMap.value[id] = await api.get(`/admin/entry-codes/${id}/qrcode`); }
  catch (e: any) { ElMessage.error(e.message); }
}

async function createInvitation(form: any) {
  const r = await api.post('/invitations', {
    ...form,
    startTime: new Date().toISOString(),
    endTime: new Date(Date.now() + 2 * 3600e3).toISOString(),
  });
  const dc = await api.get(`/invitations/${r.id}/dedicated-code`);
  return { invitation: r, scene: dc.scene };
}
async function submitEmployeeInvite() {
  employeeMsg.value = '';
  try {
    const r = await createInvitation(employeeForm.value);
    employeeScene.value = r.scene;
    employeeMsg.value = '邀约已创建，专属码已生成';
    employeeForm.value = { visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true };
    await loadEmployee();
  } catch (e: any) { employeeMsg.value = e.message; }
}
async function submitAdminInvite() {
  adminCreateMsg.value = '';
  try {
    const r = await createInvitation(adminInviteForm.value);
    adminCreateMsg.value = `邀约 ${r.invitation.code} 已创建，专属码已生成`;
    employeeScene.value = r.scene;
    adminInviteForm.value = { visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true };
    await load();
  } catch (e: any) { adminCreateMsg.value = e.message; }
}
async function showDedicatedCode(id: number) {
  const dc = await api.get(`/invitations/${id}/dedicated-code`);
  employeeScene.value = dc.scene;
}
async function cancelInvite(id: number) {
  await api.post(`/invitations/${id}/cancel`, {});
  ElMessage.success('邀约已撤销'); await loadEmployee();
}
async function copyScene() {
  try { await navigator.clipboard.writeText(employeeScene.value); ElMessage.success('专属码已复制'); }
  catch { ElMessage.warning('复制失败，请手动选择文本'); }
}

const statusText: any = { 0: '草稿', 1: '待审批', 2: '待生效', 3: '生效中', 4: '已完成', 5: '已取消', 6: '已驳回', 7: '待监护人确认' };
const roleText: any = { 1: '教职工', 2: '访客', 3: '租户管理员', 4: '门岗', 5: '监护人' };
</script>

<template>
  <div v-if="!loggedIn" class="login-page">
    <div class="login-card" :style="{ '--brand-color': brandColor }">
      <img v-if="loginLogoUrl" class="logo" :src="loginLogoUrl" :alt="activeTenantBrand?.name || '租户 Logo'" />
      <div v-else-if="loginInitials" class="logo logo-text">{{ loginInitials }}</div>
      <img v-else class="logo" src="./assets/visitorlink-icon.svg" alt="访客通" />
      <h1>{{ loginTitle }}</h1>
      <p>{{ loginSubtitle }}</p>
      <div v-if="activeTenantBrand" class="tenant-brand-card">
        <img v-if="loginLogoUrl" class="tenant-logo" :src="loginLogoUrl" alt="" />
        <div v-else class="tenant-logo tenant-logo-text">{{ loginInitials }}</div>
        <div class="tenant-brand-copy">
          <strong>{{ activeTenantBrand.name }} · 本校租户能力</strong>
          <span>{{ activeTenantBrand.welcomeText || '已按本校配置加载专属品牌与能力' }}</span>
          <div class="capability-list">
            <span v-for="cap in tenantCapabilities" :key="cap" class="capability-chip">{{ cap }}</span>
          </div>
        </div>
      </div>
      <div class="login-tabs">
        <button :class="{ active: loginMode === 'employee' }" @click="switchLoginMode('employee')">员工登录</button>
        <button :class="{ active: loginMode === 'tenant' }" @click="switchLoginMode('tenant')">租户管理员登录</button>
      </div>
      <button v-if="!linkedTenantCode" class="platform-link" :class="{ active: loginMode === 'platform' }" @click="switchLoginMode('platform')">平台管理员登录</button>
      <div class="scope-note">{{ scopeText }}</div>
      <el-form v-if="loginMode === 'employee'" label-width="100px" style="margin-top:18px">
        <el-form-item label="学校编码 / 名称">
          <el-autocomplete v-model="employeeLogin.tenantCode" :fetch-suggestions="queryTenantSuggestions" :trigger-on-focus="true" value-key="value" clearable placeholder="输入编码或选择学校" style="width:100%" @select="selectTenant" @change="rememberTenantCode">
            <template #default="{ item }">
              <div class="tenant-option"><span>{{ item.label }}</span><code>{{ item.value }}</code></div>
            </template>
          </el-autocomplete>
        </el-form-item>
        <el-form-item label="手机号"><el-input v-model="employeeLogin.phone" placeholder="13800000002" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="employeeLogin.password" type="password" show-password placeholder="Teacher@123456" /></el-form-item>
        <el-button type="primary" style="width:100%" @click="doEmployeeLogin">进入员工工作台</el-button>
      </el-form>
      <el-form v-else-if="loginMode === 'tenant'" label-width="100px" style="margin-top:18px">
        <el-form-item label="学校编码 / 名称">
          <el-autocomplete v-model="login.tenantCode" :fetch-suggestions="queryTenantSuggestions" :trigger-on-focus="true" value-key="value" clearable placeholder="输入编码或选择学校" style="width:100%" @select="selectTenant" @change="rememberTenantCode">
            <template #default="{ item }">
              <div class="tenant-option"><span>{{ item.label }}</span><code>{{ item.value }}</code></div>
            </template>
          </el-autocomplete>
        </el-form-item>
        <el-form-item label="手机号"><el-input v-model="login.phone" placeholder="13800000001" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="login.password" type="password" show-password placeholder="Admin@123456" /></el-form-item>
        <el-button type="primary" style="width:100%" @click="doLogin">进入租户管理台</el-button>
      </el-form>
      <el-form v-else label-width="80px" style="margin-top:18px">
        <el-form-item label="用户名"><el-input v-model="platformLogin.username" placeholder="admin" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="platformLogin.password" type="password" show-password placeholder="VisitorLink@2026!" /></el-form-item>
        <el-button type="primary" style="width:100%" @click="doPlatformLogin">进入平台管理台</el-button>
      </el-form>
      <div class="hint" v-if="loginMode === 'employee'">员工演示：{{ employeeLogin.tenantCode }} / 13800000002 / Teacher@123456</div>
      <div class="hint" v-else-if="loginMode === 'tenant'">租户演示：{{ login.tenantCode }} / 13800000001 / Admin@123456</div>
      <div class="hint" v-else>平台演示：admin / VisitorLink@2026!</div>
      <div class="font-credit">字体：MiSans · Xiaomi</div>
    </div>
  </div>

  <el-container v-else class="layout">
    <el-aside width="230px" class="aside">
      <div class="brand"><img class="logo sm" src="./assets/visitorlink-icon.svg" alt="" /> 访客通 · {{ identityLabel }}</div>
      <div class="slogan">{{ scopeText }}</div>
      <el-menu :default-active="menu" @select="menu = $event" class="nav">
        <el-menu-item v-for="m in activeMenus" :key="m.key" :index="m.key">
          <span>{{ m.icon }}</span><span style="margin-left:8px">{{ m.label }}</span>
        </el-menu-item>
      </el-menu>
    </el-aside>
    <el-container>
      <el-header class="header">
        <div class="header-left">
          <b>{{ title }}</b>
          <el-tag size="small" :type="loginMode === 'platform' ? 'warning' : 'success'">{{ identityLabel }}</el-tag>
          <span class="scope-inline">{{ scopeText }}</span>
        </div>
        <el-button size="small" @click="logout">退出登录</el-button>
      </el-header>
      <el-main>
        <el-card v-if="menu === 'employee-invitations'">
          <template #header>我的邀约（仅本人）</template>
          <div class="msg">仅可查看和撤销本人发起的邀约；审批由租户管理员或门岗处理。</div>
          <el-table :data="myInvitations" border size="small" style="margin-top:12px">
            <el-table-column prop="code" label="编号" width="160" />
            <el-table-column prop="visitor_name" label="访客" />
            <el-table-column prop="visitor_phone" label="手机号" />
            <el-table-column prop="reason" label="事由" />
            <el-table-column label="状态"><template #default="{row}">{{ statusText[row.status] }}</template></el-table-column>
            <el-table-column prop="start_time" label="开始" width="180" />
            <el-table-column label="操作" width="180">
              <template #default="{row}">
                <el-button size="small" @click="showDedicatedCode(row.id)">专属码</el-button>
                <el-button v-if="row.status === 1 || row.status === 2" size="small" type="danger" @click="cancelInvite(row.id)">撤销</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div v-if="employeeScene" class="scene-box">
            <div>专属码 scene（复制到小程序/H5 访客页使用）：</div>
            <code class="scene">{{ employeeScene }}</code>
            <el-button size="small" style="margin-top:8px" @click="copyScene">复制</el-button>
          </div>
        </el-card>

        <el-card v-else-if="menu === 'employee-new'">
          <template #header>发起邀约</template>
          <div class="msg">提交后自动生成专属码；需要审批时由管理员/门岗处理，您不能审批自己发起的邀约。</div>
          <el-form :model="employeeForm" label-width="100px" style="max-width:560px;margin-top:12px">
            <el-form-item label="访客姓名"><el-input v-model="employeeForm.visitorName" /></el-form-item>
            <el-form-item label="访客手机号"><el-input v-model="employeeForm.visitorPhone" /></el-form-item>
            <el-form-item label="来访事由"><el-input v-model="employeeForm.reason" /></el-form-item>
            <el-form-item label="区域 ID"><el-input-number v-model="employeeForm.areaId" :min="1" /></el-form-item>
            <el-form-item label="需要审批"><el-switch v-model="employeeForm.needApproval" /></el-form-item>
            <el-form-item><el-button type="primary" @click="submitEmployeeInvite">创建邀约并生成专属码</el-button></el-form-item>
          </el-form>
          <div v-if="employeeMsg" class="msg">{{ employeeMsg }}</div>
          <div v-if="employeeScene" class="scene-box">
            <code class="scene">{{ employeeScene }}</code>
            <el-button size="small" style="margin-top:8px" @click="copyScene">复制专属码</el-button>
          </div>
        </el-card>

        <div v-else-if="menu === 'dashboard'">
          <el-row :gutter="16">
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.total || 0 }}</div><div class="lbl">累计来访</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.today || 0 }}</div><div class="lbl">今日登记</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.pending || 0 }}</div><div class="lbl">待审批</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.passed || 0 }}</div><div class="lbl">核验放行</div></div></el-card></el-col>
          </el-row>
          <el-row :gutter="16" style="margin-top:16px">
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.deniedToday || 0 }}</div><div class="lbl">今日拒绝</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.scanCount || 0 }}</div><div class="lbl">累计扫码</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.avgScore || 0 }}</div><div class="lbl">平均评分</div></div></el-card></el-col>
            <el-col :span="6"><el-card><div class="stat"><div class="num">{{ dashboard.blacklistCount || 0 }}</div><div class="lbl">黑名单人数</div></div></el-card></el-col>
          </el-row>
          <el-card style="margin-top:16px"><template #header>近 7 日登记趋势</template>
            <div v-if="dashboard.trend?.length">
              <span v-for="p in dashboard.trend" :key="p.day" class="trend-item">{{ p.day.slice(5) }}：{{ p.count }}</span>
            </div>
            <div v-else class="msg">暂无趋势数据</div>
          </el-card>
          <el-card style="margin-top:16px"><template #header>快速入口</template>
            <el-button @click="menu='invitations'">查看邀约</el-button>
            <el-button @click="menu='approvals'">处理审批</el-button>
            <el-button @click="menu='codes'">码物料下载</el-button>
          </el-card>
        </div>

        <el-card v-else-if="menu === 'persons'">
          <template #header>人员管理（仅本校）</template>
          <div class="msg">角色说明：教职工仅管理本人邀约；租户管理员可管理本校配置与审批；门岗可核验与审批。不可修改当前登录账号的角色或停用自己。</div>
          <el-form :model="personForm" label-width="90px" style="max-width:640px;margin-top:12px">
            <el-form-item label="姓名"><el-input v-model="personForm.name" placeholder="姓名" /></el-form-item>
            <el-form-item label="手机号"><el-input v-model="personForm.phone" placeholder="手机号" /></el-form-item>
            <el-form-item label="角色">
              <el-select v-model="personForm.role" style="width:100%">
                <el-option :value="1" label="教职工" />
                <el-option :value="3" label="租户管理员" />
                <el-option :value="4" label="门岗" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="!personEditId" label="初始密码"><el-input v-model="personForm.password" type="password" show-password placeholder="至少 6 位" /></el-form-item>
            <el-form-item label="单独授权">
              <el-checkbox-group v-model="personPermissions">
                <el-checkbox v-for="p in permissionData.catalog" :key="p.code" :value="p.code">{{ p.name }}</el-checkbox>
              </el-checkbox-group>
              <div class="hint">留空则沿用角色默认权限；勾选后以所选权限为准（可在「权限配置」中调整）</div>
            </el-form-item>
            <el-form-item label="状态"><el-switch v-model="personForm.status" :active-value="1" :inactive-value="0" active-text="启用" inactive-text="停用" /></el-form-item>
            <el-form-item>
              <el-button type="primary" @click="savePerson">{{ personEditId ? '保存修改' : '新增人员' }}</el-button>
              <el-button v-if="personEditId" @click="resetPersonForm">取消编辑</el-button>
            </el-form-item>
          </el-form>
          <div v-if="personMsg" class="msg err">{{ personMsg }}</div>
          <el-table :data="persons" border size="small" style="margin-top:12px">
            <el-table-column prop="name" label="姓名" />
            <el-table-column prop="phone" label="手机号" />
            <el-table-column label="角色"><template #default="{row}">{{ roleText[row.role] || row.role }}</template></el-table-column>
            <el-table-column label="状态"><template #default="{row}"><span :style="{ color: row.status ? '#0f766e' : '#ef4444' }">{{ row.status ? '启用' : '停用' }}</span></template></el-table-column>
            <el-table-column prop="createdAt" label="创建时间" width="180" />
            <el-table-column label="操作" width="240">
              <template #default="{row}">
                <el-button size="small" @click="editPerson(row)">编辑</el-button>
                <el-button size="small" @click="togglePersonStatus(row)">{{ row.status ? '停用' : '启用' }}</el-button>
                <el-button size="small" type="warning" @click="resetPersonPassword(row)">重置密码</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'permissions'">
          <template #header>权限配置（按角色 / 按人员）</template>
          <div class="msg">按角色设置默认权限，或为单个员工单独授权/收回权限（如给老师开通审批或核验）；单独授权优先于角色默认权限。内控：任何审批人均不可审批自己发起的邀约。</div>
          <el-row :gutter="16" style="margin-top:12px">
            <el-col :span="12">
              <h3>角色默认权限</h3>
              <el-form label-width="90px">
                <el-form-item label="角色">
                  <el-select v-model="rolePermForm.role" @change="selectRolePermissions(rolePermForm.role)">
                    <el-option :value="1" label="教职工" /><el-option :value="3" label="租户管理员" /><el-option :value="4" label="门岗" />
                  </el-select>
                </el-form-item>
                <el-form-item label="权限点">
                  <el-checkbox-group v-model="rolePermForm.permissions">
                    <el-checkbox v-for="p in permissionData.catalog" :key="p.code" :value="p.code">{{ p.name }}</el-checkbox>
                  </el-checkbox-group>
                </el-form-item>
                <el-form-item><el-button type="primary" @click="saveRolePermissions">保存角色权限</el-button></el-form-item>
              </el-form>
            </el-col>
            <el-col :span="12">
              <h3>人员单独授权</h3>
              <el-form label-width="90px">
                <el-form-item label="人员">
                  <el-select v-model="personPermForm.personId" @change="selectPersonPermissions(personPermForm.personId)" filterable placeholder="选择本校人员">
                    <el-option v-for="p in persons" :key="p.id" :value="p.id" :label="`${p.name}（${roleText[p.role] || p.role}）`" />
                  </el-select>
                </el-form-item>
                <el-form-item label="权限点">
                  <el-checkbox-group v-model="personPermForm.permissions">
                    <el-checkbox v-for="p in permissionData.catalog" :key="p.code" :value="p.code">{{ p.name }}</el-checkbox>
                  </el-checkbox-group>
                </el-form-item>
                <el-form-item><el-button type="primary" :disabled="!personPermForm.personId" @click="savePersonPermissions">保存人员权限</el-button></el-form-item>
              </el-form>
            </el-col>
          </el-row>
          <el-table :data="permissionData.catalog" border size="small" style="margin-top:12px">
            <el-table-column prop="code" label="权限编码" width="180" /><el-table-column prop="name" label="名称" width="140" /><el-table-column prop="description" label="说明" />
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'branding'">
          <template #header>租户品牌（本校）</template>
          <div class="msg">Logo 支持站内路径（如 `/tenant-logos/shiyan.svg`）或 https 地址；保存后登录页、租户选择列表与访客扫码页会同步使用新品牌。</div>
          <el-form :model="brandingForm" label-width="100px" style="max-width:680px;margin-top:12px">
            <el-form-item label="学校名称"><el-input v-model="brandingForm.name" readonly /></el-form-item>
            <el-form-item label="学校编码"><el-input v-model="brandingForm.code" readonly /></el-form-item>
            <el-form-item label="Logo 地址"><el-input v-model="brandingForm.logoUrl" placeholder="/tenant-logos/shiyan.svg 或 https://..." /></el-form-item>
            <el-form-item label="品牌色">
              <div class="form-row" style="margin-top:0">
                <el-color-picker v-model="brandingForm.brandColor" />
                <el-input v-model="brandingForm.brandColor" style="width:140px" placeholder="#14B8A6" />
              </div>
            </el-form-item>
            <el-form-item label="简介/欢迎语">
              <el-input v-model="brandingForm.welcomeText" type="textarea" :rows="3" maxlength="255" show-word-limit placeholder="例如：欢迎来到实验小学，请配合门岗核验" />
            </el-form-item>
            <el-form-item><el-button type="primary" @click="saveBranding">保存品牌设置</el-button></el-form-item>
          </el-form>
          <div v-if="brandingMsg" class="msg err">{{ brandingMsg }}</div>
          <div class="tenant-brand-card branding-preview" :style="{ '--brand-color': brandingForm.brandColor }">
            <img v-if="brandingForm.logoUrl" class="tenant-logo" :src="brandingForm.logoUrl" alt="Logo 预览" />
            <div v-else class="tenant-logo tenant-logo-text">{{ (brandingForm.shortName || brandingForm.name || '校').slice(0, 2) }}</div>
            <div class="tenant-brand-copy">
              <strong>{{ brandingForm.name }} · 登录页预览</strong>
              <span>{{ brandingForm.welcomeText || '欢迎来到本校，请配合门岗核验' }}</span>
            </div>
          </div>
        </el-card>

        <el-card v-else-if="menu === 'invitations'">
          <template #header>邀约与自助登记</template>
          <el-table :data="invitations" border size="small">
            <el-table-column prop="code" label="编号" width="150" />
            <el-table-column prop="visitor_name" label="访客" />
            <el-table-column prop="visitor_phone" label="手机号" />
            <el-table-column label="来源"><template #default="{row}">{{ row.source === 2 ? '自助登记' : '教职工邀约' }}</template></el-table-column>
            <el-table-column label="状态"><template #default="{row}">{{ statusText[row.status] }}</template></el-table-column>
            <el-table-column prop="reason" label="事由" />
            <el-table-column prop="created_at" label="创建时间" width="180" />
          </el-table>
          <div class="form-row">
            <el-input v-model="adminInviteForm.visitorName" placeholder="访客姓名" style="width:140px" />
            <el-input v-model="adminInviteForm.visitorPhone" placeholder="访客手机号" style="width:160px" />
            <el-input v-model="adminInviteForm.reason" placeholder="事由" style="width:180px" />
            <el-input-number v-model="adminInviteForm.areaId" :min="1" style="width:120px" />
            <el-switch v-model="adminInviteForm.needApproval" active-text="需审批" inactive-text="免审批" />
            <el-button type="primary" @click="submitAdminInvite">代发邀约</el-button>
          </div>
          <div v-if="adminCreateMsg" class="msg">{{ adminCreateMsg }}</div>
          <div v-if="employeeScene && adminCreateMsg" class="scene-box">
            <code class="scene">{{ employeeScene }}</code>
            <el-button size="small" style="margin-top:8px" @click="copyScene">复制专属码</el-button>
          </div>
        </el-card>

        <el-card v-else-if="menu === 'approvals'">
          <template #header>审批待办</template>
          <div class="msg">内控规则：不可审批本人发起的邀约；本人发起的邀约不会出现在待办中。</div>
          <el-table :data="approvals" border size="small">
            <el-table-column prop="visitor_name" label="访客" />
            <el-table-column prop="visitor_phone" label="手机号" />
            <el-table-column prop="reason" label="事由" />
            <el-table-column prop="created_at" label="提交时间" width="180" />
            <el-table-column label="操作" width="160">
              <template #default="{row}">
                <el-button size="small" type="primary" @click="approve(row.id)">通过</el-button>
                <el-button size="small" type="danger" @click="reject(row.id)">驳回</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'codes'">
          <template #header>固定码物料（可下载打印）</template>
          <el-table :data="codes" border size="small">
            <el-table-column label="类型"><template #default="{row}">{{ row.code_type === 1 ? '固定邀约码' : '固定访客码' }}</template></el-table-column>
            <el-table-column prop="scene_name" label="入口名称" />
            <el-table-column prop="scene_id" label="sceneId" />
            <el-table-column prop="scan_count" label="扫码次数" />
            <el-table-column label="scene（用于生成物料）"><template #default="{row}"><code class="scene">{{ row.scene }}</code></template></el-table-column>
            <el-table-column label="操作" width="180">
              <template #default="{row}">
                <el-button size="small" @click="showQrcode(row.id)">生成二维码</el-button>
                <el-button size="small" @click="resetCode(row.id)">重置</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div v-for="(q, id) in qrMap" :key="id" class="scene-box" style="display:flex;align-items:center;gap:16px;margin-top:12px">
            <img :src="q.qrDataUrl" :alt="q.sceneName" style="width:140px;height:140px;background:#fff" />
            <div>
              <div><b>{{ q.sceneName || q.sceneId }}</b> · 扫码直达访客入口</div>
              <div class="codebox" style="margin:6px 0">{{ q.url }}</div>
              <a :href="q.qrDataUrl" :download="q.filename" class="el-button el-button--primary el-button--small">下载二维码图片</a>
            </div>
          </div>
          <div class="form-row">
            <el-input v-model="newCode.sceneId" placeholder="sceneId，如 reception2" style="width:200px" />
            <el-input v-model="newCode.sceneName" placeholder="入口名称" style="width:200px" />
            <el-button type="primary" @click="addCode">新增访客码</el-button>
          </div>
        </el-card>

        <el-card v-else-if="menu === 'channels'">
          <template #header>钉钉 / 企业微信对接（租户独立）</template>
          <el-form :model="channelForm" label-width="120px" style="max-width:600px">
            <el-form-item label="渠道"><el-select v-model="channelForm.channelType"><el-option label="钉钉" value="dingtalk" /><el-option label="企业微信" value="wecom" /></el-select></el-form-item>
            <el-form-item label="CorpId"><el-input v-model="channelForm.corpId" /></el-form-item>
            <el-form-item label="AppKey"><el-input v-model="channelForm.appKey" /></el-form-item>
            <el-form-item label="AppSecret"><el-input v-model="channelForm.appSecret" type="password" show-password /></el-form-item>
            <el-form-item label="AgentId"><el-input v-model="channelForm.agentId" /></el-form-item>
            <el-form-item label="钉钉流程编码"><el-input v-model="channelForm.approvalProcessCode" placeholder="approvalProcessCode" /></el-form-item>
            <el-form-item label="企微审批模板"><el-input v-model="channelForm.approvalTemplateId" placeholder="approvalTemplateId" /></el-form-item>
            <el-form-item label="回调密钥"><el-input v-model="channelForm.callbackSecret" placeholder="留空则自动生成并保留原值" /></el-form-item>
            <el-form-item label="审批模块"><el-switch v-model="channelForm.approvalEnabled" /></el-form-item>
            <el-form-item label="通知模块"><el-switch v-model="channelForm.notifyEnabled" /></el-form-item>
            <el-form-item><el-button type="primary" @click="saveChannel">保存凭据</el-button><el-button style="margin-left:8px" @click="testChannel">连通性测试</el-button></el-form-item>
          </el-form>
          <el-table :data="channels" border size="small">
            <el-table-column prop="channel_type" label="渠道" />
            <el-table-column prop="corp_id" label="CorpId" />
            <el-table-column prop="agent_id" label="AgentId" />
            <el-table-column label="审批"><template #default="{row}">{{ row.approval_enabled ? '已启用' : '未启用' }}</template></el-table-column>
            <el-table-column label="通知"><template #default="{row}">{{ row.notify_enabled === 0 ? '未启用' : '已启用' }}</template></el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'rules'">
          <template #header>审批与自助登记规则</template>
          <el-form :model="rules" label-width="200px" style="max-width:560px">
            <el-form-item label="来访人数上限"><el-input-number v-model="rules.max_count" :min="1" /></el-form-item>
            <el-form-item label="最长天数"><el-input-number v-model="rules.max_days" :min="1" /></el-form-item>
            <el-form-item label="需要审批"><el-switch v-model="rules.need_approval" :active-value="1" :inactive-value="0" /></el-form-item>
            <el-form-item label="开放自助登记"><el-switch v-model="rules.self_register_enabled" :active-value="1" :inactive-value="0" /></el-form-item>
            <el-form-item label="自助登记需审批"><el-switch v-model="rules.self_register_need_approval" :active-value="1" :inactive-value="0" /></el-form-item>
            <el-form-item><el-button type="primary" @click="saveRules">保存规则</el-button></el-form-item>
          </el-form>
        </el-card>

        <el-card v-else-if="menu === 'logs'">
          <template #header>通行台账</template>
          <el-table :data="logs" border size="small">
            <el-table-column prop="id" label="ID" width="70" />
            <el-table-column prop="person_id" label="人员ID" />
            <el-table-column prop="device_id" label="核验端" />
            <el-table-column label="方式"><template #default="{row}">{{ row.method === 2 ? '数字码' : '二维码' }}</template></el-table-column>
            <el-table-column label="结果"><template #default="{row}">{{ row.result === 1 ? '放行' : '拒绝' }}</template></el-table-column>
            <el-table-column prop="reason" label="说明" />
            <el-table-column prop="created_at" label="时间" width="180" />
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'blacklist'">
          <template #header>黑名单管理（手机号哈希存储）</template>
          <div class="form-row">
            <el-input v-model="blackForm.phone" placeholder="手机号" style="width:200px" />
            <el-input v-model="blackForm.personId" placeholder="人员ID（可选）" style="width:160px" />
            <el-input v-model="blackForm.reason" placeholder="原因" style="width:240px" />
            <el-button type="primary" @click="addBlacklist">加入黑名单</el-button>
          </div>
          <el-table :data="blacklist" border size="small" style="margin-top:12px">
            <el-table-column prop="id" label="ID" width="70" />
            <el-table-column prop="person_id" label="人员ID" />
            <el-table-column label="手机号哈希"><template #default="{row}"><code class="scene">{{ row.phone_hash && row.phone_hash.slice(0, 16) }}…</code></template></el-table-column>
            <el-table-column prop="reason" label="原因" />
            <el-table-column prop="created_at" label="时间" width="180" />
            <el-table-column label="操作" width="90"><template #default="{row}"><el-button size="small" type="danger" @click="removeBlacklist(row.id)">移除</el-button></template></el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'templates'">
          <template #header>通知模板（双大括号变量占位符）</template>
          <el-form :model="templateForm" label-width="100px" style="max-width:680px">
            <el-form-item label="渠道"><el-select v-model="templateForm.channelType"><el-option label="全部（默认）" value="all" /><el-option label="钉钉" value="dingtalk" /><el-option label="企业微信" value="wecom" /><el-option label="小程序" value="wxmini" /></el-select></el-form-item>
            <el-form-item label="代码"><el-input v-model="templateForm.code" placeholder="invitation_created / approval_result / guardian_required / checkout_done" /></el-form-item>
            <el-form-item label="内容"><el-input v-model="templateForm.content" type="textarea" :rows="3" /></el-form-item>
            <el-form-item label="启用"><el-switch v-model="templateForm.enabled" /></el-form-item>
            <el-form-item><el-button type="primary" @click="saveTemplate">保存模板</el-button></el-form-item>
          </el-form>
          <el-table :data="templates" border size="small">
            <el-table-column prop="channel_type" label="渠道" width="100" />
            <el-table-column prop="code" label="代码" width="180" />
            <el-table-column prop="content" label="内容" />
            <el-table-column label="状态"><template #default="{row}">{{ row.enabled ? '启用' : '停用' }}</template></el-table-column>
            <el-table-column label="操作" width="90"><template #default="{row}"><el-button size="small" @click="toggleTemplate(row.id)">切换</el-button></template></el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'openapi'">
          <template #header>校方系统开放接口密钥</template>
          <el-button type="primary" @click="createOpenCredential">创建新密钥</el-button>
          <el-table :data="openCredentials" border size="small" style="margin-top:12px">
            <el-table-column prop="app_key" label="AppKey" />
            <el-table-column label="状态"><template #default="{row}">{{ row.enabled ? '启用' : '停用' }}</template></el-table-column>
            <el-table-column prop="last_used_at" label="最近调用" width="180" />
            <el-table-column prop="created_at" label="创建时间" width="180" />
            <el-table-column label="操作" width="180">
              <template #default="{row}">
                <el-button size="small" @click="resetOpenCredential(row.id)">重置</el-button>
                <el-button size="small" @click="toggleOpenCredential(row)">{{ row.enabled ? '停用' : '启用' }}</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'audit'">
          <template #header>操作审计日志</template>
          <el-table :data="operationLogs" border size="small">
            <el-table-column prop="id" label="ID" width="70" />
            <el-table-column prop="action" label="动作" width="220" />
            <el-table-column prop="target" label="对象" />
            <el-table-column prop="actor_id" label="操作者" width="90" />
            <el-table-column label="详情"><template #default="{row}"><code class="scene">{{ row.detail }}</code></template></el-table-column>
            <el-table-column prop="created_at" label="时间" width="180" />
          </el-table>
        </el-card>

        <el-card v-else-if="menu === 'tenants'">
          <template #header>租户（学校）管理 · 仅平台管理员可见</template>
          <div class="msg">管理范围：开通/编辑租户基本信息、创建与重置租户管理员、启停学校；不查看具体访客业务数据。</div>
          <el-table :data="tenants" border size="small" style="margin-top:12px">
            <el-table-column prop="id" label="ID" width="70" />
            <el-table-column prop="name" label="学校" />
            <el-table-column prop="code" label="编码" />
            <el-table-column prop="domain" label="域名" />
            <el-table-column prop="expire_at" label="到期时间" />
            <el-table-column prop="brand_color" label="品牌色" />
            <el-table-column label="状态"><template #default="{row}">{{ row.status ? '正常' : '停用' }}</template></el-table-column>
            <el-table-column label="操作" width="220">
              <template #default="{row}">
                <el-button size="small" @click="editTenant(row)">编辑/管理员</el-button>
                <el-button size="small" @click="toggleTenant(row)">{{ row.status ? '停用' : '启用' }}</el-button>
              </template>
            </el-table-column>
          </el-table>

          <el-divider />
          <h3>{{ tenantForm.id ? `编辑租户：${tenantForm.name}（ID ${tenantForm.id}）` : '开通新租户与租户管理员' }}</h3>
          <el-form :model="tenantForm" label-width="110px" style="max-width:720px;margin-top:12px">
            <el-form-item label="学校名称"><el-input v-model="tenantForm.name" placeholder="如：实验小学" /></el-form-item>
            <el-form-item label="学校编码"><el-input v-model="tenantForm.code" :disabled="!!tenantForm.id" placeholder="如：shiyan" /></el-form-item>
            <el-form-item label="简称"><el-input v-model="tenantForm.shortName" /></el-form-item>
            <el-form-item label="域名"><el-input v-model="tenantForm.domain" placeholder="可选" /></el-form-item>
            <el-form-item label="企微/钉钉 CorpId"><el-input v-model="tenantForm.wxAppid" placeholder="可选" /></el-form-item>
            <el-form-item label="Logo 地址"><el-input v-model="tenantForm.logoUrl" placeholder="/tenant-logos/xxx.svg" /></el-form-item>
            <el-form-item label="品牌色"><el-color-picker v-model="tenantForm.brandColor" /></el-form-item>
            <el-form-item label="欢迎语"><el-input v-model="tenantForm.welcomeText" /></el-form-item>
            <el-form-item label="套餐 ID"><el-input-number v-model="tenantForm.planId" :min="1" /></el-form-item>
            <el-form-item label="到期时间"><el-input v-model="tenantForm.expireAt" placeholder="YYYY-MM-DDTHH:mm" /></el-form-item>
            <el-form-item label="启用状态"><el-switch v-model="tenantForm.status" :active-value="1" :inactive-value="0" active-text="启用" inactive-text="停用" /></el-form-item>
            <template v-if="!tenantForm.id">
              <el-form-item label="管理员姓名"><el-input v-model="tenantForm.adminName" placeholder="租户管理员姓名" /></el-form-item>
              <el-form-item label="管理员手机号"><el-input v-model="tenantForm.adminPhone" placeholder="登录用手机号" /></el-form-item>
              <el-form-item label="管理员初始密码"><el-input v-model="tenantForm.adminPassword" type="password" show-password placeholder="至少 6 位" /></el-form-item>
            </template>
            <el-form-item>
              <el-button type="primary" @click="saveTenant">{{ tenantForm.id ? '保存租户信息' : '开通租户与管理员' }}</el-button>
              <el-button @click="resetTenantForm">重置表单</el-button>
            </el-form-item>
          </el-form>
          <div v-if="tenantMsg" class="msg err">{{ tenantMsg }}</div>

          <template v-if="tenantForm.id">
            <el-divider />
            <h3>本校租户管理员账号</h3>
            <el-table :data="tenantAdmins" border size="small" style="margin-top:12px">
              <el-table-column prop="id" label="ID" width="70" /><el-table-column prop="name" label="姓名" />
              <el-table-column prop="phone" label="手机号" />
              <el-table-column label="状态"><template #default="{row}">{{ row.status ? '启用' : '停用' }}</template></el-table-column>
              <el-table-column label="操作" width="120"><template #default="{row}"><el-button size="small" type="warning" @click="resetTenantAdminPassword(row)">重置密码</el-button></template></el-table-column>
            </el-table>
            <div class="form-row">
              <el-input v-model="tenantForm.adminName" placeholder="新增管理员姓名" style="width:160px" />
              <el-input v-model="tenantForm.adminPhone" placeholder="手机号" style="width:160px" />
              <el-input v-model="tenantForm.adminPassword" type="password" placeholder="初始密码（至少 6 位）" style="width:180px" />
              <el-button type="primary" @click="addTenantAdmin">新增租户管理员</el-button>
            </div>
          </template>
        </el-card>

        <el-card v-else-if="menu === 'sms-config'">
          <template #header>短信服务配置 · 仅平台管理员可见</template>
          <div class="msg">用于访客手机号验证码登录。桩模式（stub）仅本地演示、不实际发送；生产选择 HTTP 网关并配置 endpoint、签名字段与鉴权密钥。密钥加密存储，读取时不回显明文（留空表示保持原密钥）。网关收到 POST：{ phone, code, signName, templateCode, appKey }，并携带 x-vl-timestamp / x-vl-signature（HMAC-SHA256）。</div>
          <el-form :model="smsForm" label-width="130px" style="max-width:640px;margin-top:12px">
            <el-form-item label="服务商模式">
              <el-select v-model="smsForm.provider">
                <el-option label="桩模式（本地演示）" value="stub" />
                <el-option label="HTTP 短信网关" value="http" />
              </el-select>
            </el-form-item>
            <el-form-item label="启用发送"><el-switch v-model="smsForm.enabled" /></el-form-item>
            <el-form-item label="网关地址"><el-input v-model="smsForm.endpoint" placeholder="https://sms.example.com/send" /></el-form-item>
            <el-form-item label="AppKey"><el-input v-model="smsForm.appKey" /></el-form-item>
            <el-form-item label="AppSecret">
              <el-input v-model="smsForm.appSecret" type="password" show-password :placeholder="smsForm.hasSecret ? '已配置，留空保持不变' : '未配置'" />
            </el-form-item>
            <el-form-item label="短信签名"><el-input v-model="smsForm.signName" /></el-form-item>
            <el-form-item label="模板编码"><el-input v-model="smsForm.templateCode" /></el-form-item>
            <el-form-item label="发送冷却(秒)"><el-input-number v-model="smsForm.cooldownSec" :min="10" /></el-form-item>
            <el-form-item label="窗口上限(条)"><el-input-number v-model="smsForm.maxPerWindow" :min="1" /></el-form-item>
            <el-form-item label="统计窗口(分钟)"><el-input-number v-model="smsForm.windowMinutes" :min="1" /></el-form-item>
            <el-form-item>
              <el-button type="primary" @click="saveSmsConfig">保存配置</el-button>
            </el-form-item>
          </el-form>
          <el-divider />
          <div class="form-row">
            <el-input v-model="smsTestPhone" placeholder="测试手机号" style="width:220px" />
            <el-button @click="testSmsConfig">发送测试</el-button>
          </div>
          <div v-if="smsMsg" class="msg" style="margin-top:10px">{{ smsMsg }}</div>
        </el-card>

        <el-card v-else-if="menu === 'platform-audit'">
          <template #header>跨租户审计 · 仅平台管理员可见</template>
          <div class="msg">管理范围：查看平台创建的租户及启停操作留痕，审计记录不展示访客敏感信息。</div>
          <el-table :data="platformAudit" border size="small" style="margin-top:12px">
            <el-table-column prop="tenant_id" label="租户ID" width="90" />
            <el-table-column prop="actor_id" label="操作者" width="90" />
            <el-table-column prop="action" label="动作" width="220" />
            <el-table-column prop="target" label="对象" />
            <el-table-column prop="created_at" label="时间" width="180" />
          </el-table>
        </el-card>
      </el-main>
    </el-container>
  </el-container>
</template>

<style>
* { box-sizing: border-box; }
body { margin: 0; font-family: "MiSans VF", "MiSans", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1f2937; }
.login-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; background: linear-gradient(120deg,#16324f,#0f5f5c); }
.login-card { width: 420px; background: #fff; border-radius: 16px; padding: 32px; text-align: center; box-shadow: 0 20px 60px rgba(0,0,0,.25); }
.login-tabs { display: flex; gap: 8px; margin-bottom: 6px; }
.login-tabs button { flex: 1; padding: 10px 8px; border: 1px solid #d1d5db; background: #f9fafb; border-radius: 8px; cursor: pointer; font-size: 13px; color: #4b5563; }
.login-tabs button.active { border-color: var(--brand-color, #0f5f5c); background: var(--brand-color, #0f5f5c); color: #fff; font-weight: 600; }
.platform-link { display: inline-block; margin: 8px auto 12px; padding: 0; border: none; background: none; cursor: pointer; font-size: 12px; color: #6b7280; text-decoration: underline; }
.platform-link.active { color: var(--brand-color, #0f766e); font-weight: 700; }
.tenant-option { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.tenant-option code { color: #94a3b8; font-size: 11px; }
.tenant-brand-card { display: flex; align-items: center; gap: 12px; text-align: left; padding: 12px; margin-bottom: 16px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0; }
.tenant-logo { width: 40px; height: 40px; border-radius: 10px; object-fit: contain; flex: none; }
.tenant-logo-text { display: flex; align-items: center; justify-content: center; background: var(--brand-color, #0f5f5c); color: #fff; font-weight: 700; font-size: 14px; }
.tenant-brand-copy { min-width: 0; }
.tenant-brand-copy strong { display: block; font-size: 13px; color: #111827; }
.tenant-brand-copy span { display: block; margin-top: 2px; font-size: 12px; color: #6b7280; line-height: 1.5; }
.capability-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.capability-chip { padding: 2px 8px; border-radius: 999px; font-size: 11px; color: var(--brand-color, #0f766e); border: 1px solid currentColor; }
.scope-note { font-size: 12px; line-height: 1.6; color: var(--brand-color, #0f766e); background: #f0fdfa; border: 1px solid #ccfbf1; border-radius: 8px; padding: 8px 10px; }
.login-card .el-button--primary { background-color: var(--brand-color, #0f5f5c); border-color: var(--brand-color, #0f5f5c); }
.login-card h1 { font-size: 20px; margin: 16px 0 4px; }
.login-card p { color: #6b7280; font-size: 13px; margin-bottom: 16px; }
.hint { font-size: 12px; color: #9ca3af; margin-top: 14px; }
.font-credit { font-size: 11px; color: #cbd5e1; margin-top: 4px; }
.logo { width: 52px; height: 52px; border-radius: 14px; display: inline-block; object-fit: contain; vertical-align: middle; }
.logo-text { display: inline-flex; align-items: center; justify-content: center; background: var(--brand-color, #0f5f5c); color: #fff; font-size: 20px; font-weight: 800; }
.logo.sm { width: 32px; height: 32px; border-radius: 8px; flex: none; }
.layout { min-height: 100vh; }
.aside { background: #16324f; color: #fff; padding: 18px 12px; }
.brand { font-size: 18px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.slogan { font-size: 11px; color: #93c5fd; margin: 8px 0 18px 4px; }
.nav { background: transparent !important; border-right: none !important; }
.nav .el-menu-item { color: #cbd5e1 !important; }
.nav .el-menu-item.is-active { background: rgba(20,184,166,.25) !important; color: #fff !important; }
.header { background: #fff; border-bottom: 1px solid #e5e7eb; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.header-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
.scope-inline { font-size: 12px; color: #6b7280; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.slogan { white-space: normal; line-height: 1.5; }
.stat { text-align: center; padding: 10px 0; }
.stat .num { font-size: 28px; font-weight: 700; color: #0f5f5c; }
.stat .lbl { font-size: 12px; color: #6b7280; }
.scene { font-size: 11px; word-break: break-all; }
.form-row { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.trend-item { display: inline-block; margin: 4px 16px 4px 0; font-size: 13px; color: #0f5f5c; }
.scene-box { margin-top: 12px; padding: 12px; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; }
</style>
