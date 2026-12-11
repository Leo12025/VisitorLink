import { db } from '../common/db';
import { decrypt, encrypt, randomSecret } from '../common/crypto';
import { config } from '../config';

export interface ChannelUser { userId: string; name: string; phone?: string; dept?: string; }
export interface ChannelTestResult { ok: boolean; mode: 'stub' | 'real'; message: string; }
export interface ChannelGateway {
  type: string;
  getUserByCode(code: string, tenantId: number): Promise<ChannelUser>;
  sendMessage(userId: string, template: string, data: Record<string, any>, tenantId: number): Promise<void>;
  createApprovalTodo(userId: string, approvalId: number, tenantId: number): Promise<string>;
  testConnection(tenantId: number): Promise<ChannelTestResult>;
}

interface ChannelRow {
  id: number;
  tenant_id: number;
  channel_type: string;
  corp_id?: string;
  app_key?: string;
  app_secret_enc?: string;
  agent_id?: string;
  approval_process_code?: string;
  approval_template_id?: string;
  callback_secret?: string;
  notify_enabled?: number;
}

async function loadCredential(tenantId: number, type: string): Promise<ChannelRow | null> {
  const rows: any[] = await db.platformQuery(
    'SELECT * FROM channel_credential WHERE tenant_id = ? AND channel_type = ? AND enabled = 1',
    [tenantId, type],
  );
  return (rows[0] as ChannelRow) || null;
}

function isReal(row: ChannelRow | null): row is ChannelRow {
  return !!row && !!row.app_secret_enc && !!(row.app_key || row.corp_id);
}

function secretOf(row: ChannelRow): string {
  return decrypt(row.app_secret_enc || '', config.jwtSecret);
}

function checkBiz(result: any): any {
  if (result && result.errcode !== undefined && Number(result.errcode) !== 0) {
    throw new Error(`渠道接口错误 ${result.errcode}: ${result.errmsg || ''}`);
  }
  return result;
}

async function requestJson(url: string, options: RequestInit = {}): Promise<any> {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`渠道接口 HTTP ${res.status}: ${text.slice(0, 120)}`);
  try { return checkBiz(JSON.parse(text)); } catch (e: any) {
    if (e instanceof SyntaxError) throw new Error(`渠道接口返回非 JSON: ${text.slice(0, 80)}`);
    throw e;
  }
}

/** 无真实企业凭据时的可识别桩实现，保证本地全流程可验证 */
class StubGateway implements ChannelGateway {
  constructor(public type: string) {}
  async getUserByCode(code: string, _tenantId: number): Promise<ChannelUser> {
    return { userId: `${this.type}-${code}`, name: `${this.type}用户`, phone: '13800000000' };
  }
  async sendMessage(userId: string, template: string, data: Record<string, any>, _tenantId: number) {
    console.log(`[channel:${this.type}] send ${template} to ${userId}`, data);
  }
  async createApprovalTodo(userId: string, approvalId: number, _tenantId: number) {
    return `${this.type}-appr-${approvalId}-${randomSecret(8)}`;
  }
  async testConnection(_tenantId: number): Promise<ChannelTestResult> {
    return { ok: true, mode: 'stub', message: '本地桩模式：未配置真实企业凭据' };
  }
}

/** 钉钉企业内部应用：accessToken / 免登 / 消息 / 审批待办 */
class DingTalkGateway extends StubGateway {
  constructor() { super('dingtalk'); }

  private async token(row: ChannelRow): Promise<string> {
    const url = `https://oapi.dingtalk.com/v1/oauth2/accessToken?appkey=${encodeURIComponent(row.app_key || '')}&appsecret=${encodeURIComponent(secretOf(row))}`;
    const data = await requestJson(url);
    if (!data.access_token) throw new Error('钉钉未返回 access_token');
    return data.access_token;
  }

  async getUserByCode(code: string, tenantId: number): Promise<ChannelUser> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.getUserByCode(code, tenantId);
    const token = await this.token(row);
    const data = await requestJson(`https://oapi.dingtalk.com/topapi/v2/user/getuserinfo?access_token=${token}`, {
      method: 'POST', body: JSON.stringify({ code }),
    });
    return {
      userId: String(data.userid || data.user_id || code),
      name: data.name || '',
      phone: data.mobile,
      dept: data.dept_id ? String(data.dept_id) : undefined,
    };
  }

  async sendMessage(userId: string, template: string, data: Record<string, any>, tenantId: number): Promise<void> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.sendMessage(userId, template, data, tenantId);
    const token = await this.token(row);
    const content = data?.content ? String(data.content) : (data && Object.keys(data).length ? `${template} ${JSON.stringify(data)}` : template);
    await requestJson(`https://oapi.dingtalk.com/topapi/message/corpconversation/asyncsend_v2?access_token=${token}`, {
      method: 'POST',
      body: JSON.stringify({
        agent_id: row.agent_id, userid_list: String(userId), msgtype: 'text', text: { content },
      }),
    });
  }

  async createApprovalTodo(userId: string, approvalId: number, tenantId: number): Promise<string> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.createApprovalTodo(userId, approvalId, tenantId);
    const processCode = row.approval_process_code || row.agent_id;
    if (!processCode) throw new Error('钉钉审批流程编码未配置（approvalProcessCode）');
    const token = await this.token(row);
    const data = await requestJson(`https://oapi.dingtalk.com/topapi/processinstance/create?access_token=${token}`, {
      method: 'POST',
      body: JSON.stringify({
        process_code: processCode,
        originator_user_id: String(userId),
        dept_id: -1,
        approvers: [String(userId)],
        form_component_values: [{ name: '审批单号', value: String(approvalId) }],
      }),
    });
    return String(data.process_instance_id || data.instanceId || `dingtalk-appr-${approvalId}`);
  }

  async testConnection(tenantId: number): Promise<ChannelTestResult> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.testConnection(tenantId);
    await this.token(row);
    return { ok: true, mode: 'real', message: '钉钉 access_token 获取成功' };
  }
}

/** 企业微信：accessToken / 免登 / 消息 / 审批申请 */
class WeComGateway extends StubGateway {
  constructor() { super('wecom'); }

  private async token(row: ChannelRow): Promise<string> {
    const url = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(row.corp_id || row.app_key || '')}&corpsecret=${encodeURIComponent(secretOf(row))}`;
    const data = await requestJson(url);
    if (!data.access_token) throw new Error('企业微信未返回 access_token');
    return data.access_token;
  }

  async getUserByCode(code: string, tenantId: number): Promise<ChannelUser> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.getUserByCode(code, tenantId);
    const token = await this.token(row);
    const info = await requestJson(`https://qyapi.weixin.qq.com/cgi-bin/user/getuserinfo?access_token=${token}&code=${encodeURIComponent(code)}`);
    const userId = String(info.UserId || info.userid || code);
    let name = '';
    let phone = '';
    try {
      const detail = await requestJson(`https://qyapi.weixin.qq.com/cgi-bin/user/get?access_token=${token}&userid=${encodeURIComponent(userId)}`);
      name = detail.name || '';
      phone = detail.mobile || '';
    } catch { /* 通讯录权限不足时仍可完成免登 */ }
    return { userId, name, phone, dept: info.Department ? String(info.Department[0]) : undefined };
  }

  async sendMessage(userId: string, template: string, data: Record<string, any>, tenantId: number): Promise<void> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.sendMessage(userId, template, data, tenantId);
    const token = await this.token(row);
    const content = data?.content ? String(data.content) : (data && Object.keys(data).length ? `${template} ${JSON.stringify(data)}` : template);
    await requestJson(`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${token}`, {
      method: 'POST',
      body: JSON.stringify({
        touser: String(userId), msgtype: 'text', agentid: Number(row.agent_id || 0), text: { content },
      }),
    });
  }

  async createApprovalTodo(userId: string, approvalId: number, tenantId: number): Promise<string> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.createApprovalTodo(userId, approvalId, tenantId);
    if (!row.approval_template_id) throw new Error('企业微信审批模板 ID 未配置（approvalTemplateId）');
    const token = await this.token(row);
    const data = await requestJson(`https://qyapi.weixin.qq.com/cgi-bin/oa/applyevent?access_token=${token}`, {
      method: 'POST',
      body: JSON.stringify({
        creator_userid: String(userId),
        template_id: row.approval_template_id,
        use_template_approver: 0,
        approver: [{ attr: 1, userid: [String(userId)] }],
        apply_data: { contents: [] },
        summary_list: [{ key: '审批单号', value: { type: 'text', text: String(approvalId) } }],
      }),
    });
    return String(data.sp_no || `wecom-appr-${approvalId}`);
  }

  async testConnection(tenantId: number): Promise<ChannelTestResult> {
    const row = await loadCredential(tenantId, this.type);
    if (!isReal(row)) return super.testConnection(tenantId);
    await this.token(row);
    return { ok: true, mode: 'real', message: '企业微信 access_token 获取成功' };
  }
}

class WxMiniGateway extends StubGateway {
  constructor() { super('wxmini'); }
}

export function getGateway(type: string): ChannelGateway {
  switch (type) {
    case 'dingtalk': return new DingTalkGateway();
    case 'wecom': return new WeComGateway();
    default: return new WxMiniGateway();
  }
}

export async function getTenantChannels(tenantId: number) {
  const rows: any[] = await db.platformQuery('SELECT * FROM channel_credential WHERE tenant_id = ? AND enabled = 1', [tenantId]);
  return rows.map((r) => ({ ...r, appSecretEnc: r.app_secret_enc }));
}

export async function saveCredential(tenantId: number, type: string, data: any) {
  await db.platformExecute(
    `INSERT INTO channel_credential
       (tenant_id, channel_type, corp_id, app_key, app_secret_enc, agent_id, approval_process_code,
        approval_template_id, approval_enabled, notify_enabled, callback_secret, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE
       corp_id = VALUES(corp_id), app_key = VALUES(app_key),
       app_secret_enc = IF(VALUES(app_secret_enc) = '', app_secret_enc, VALUES(app_secret_enc)),
       agent_id = VALUES(agent_id), approval_process_code = VALUES(approval_process_code),
       approval_template_id = VALUES(approval_template_id), approval_enabled = VALUES(approval_enabled),
       notify_enabled = VALUES(notify_enabled), enabled = 1`,
    [
      tenantId, type, data.corpId || '', data.appKey || '',
      data.appSecret ? encrypt(String(data.appSecret), config.jwtSecret) : '',
      data.agentId || '', data.approvalProcessCode || '', data.approvalTemplateId || '',
      data.approvalEnabled ? 1 : 0, data.notifyEnabled === undefined ? 1 : (data.notifyEnabled ? 1 : 0),
      data.callbackSecret || randomSecret(24),
    ],
  );
}
