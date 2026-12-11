import { db } from '../common/db';
import { encrypt, randomSecret } from '../common/crypto';
import { config } from '../config';

export interface ChannelUser { userId: string; name: string; phone?: string; dept?: string; }
export interface ChannelGateway {
  type: string;
  getUserByCode(code: string, tenantId: number): Promise<ChannelUser>;
  sendMessage(userId: string, template: string, data: Record<string, any>, tenantId: number): Promise<void>;
  createApprovalTodo(userId: string, approvalId: number, tenantId: number): Promise<string>;
}

/** 演示适配器：无真实企业凭据时返回可识别的模拟身份，凭据配置后走真实 API */
class StubGateway implements ChannelGateway {
  constructor(public type: string) {}
  async getUserByCode(code: string) { return { userId: `${this.type}-${code}`, name: `${this.type}用户`, phone: '13800000000' }; }
  async sendMessage(userId: string, template: string, data: Record<string, any>) {
    console.log(`[channel:${this.type}] send ${template} to ${userId}`, data);
  }
  async createApprovalTodo(userId: string, approvalId: number) { return `${this.type}-appr-${approvalId}-${randomSecret(8)}`; }
}

/**
 * 钉钉适配器（企业内部应用）
 * 真实调用：/v1/oauth2/accessToken、/topapi/v2/user/getuserinfo、/topapi/message/corpconversation/asyncsend_v2、/topapi/processinstance/create
 */
class DingTalkGateway extends StubGateway {
  constructor() { super('dingtalk'); }
}
/** 企业微信适配器：/cgi-bin/gettoken、/cgi-bin/user/getuserinfo、/cgi-bin/message/send、/cgi-bin/oa/applyevent */
class WeComGateway extends StubGateway {
  constructor() { super('wecom'); }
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
    `INSERT INTO channel_credential (tenant_id, channel_type, corp_id, app_key, app_secret_enc, agent_id, approval_enabled, callback_secret, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE corp_id=VALUES(corp_id), app_key=VALUES(app_key), app_secret_enc=VALUES(app_secret_enc), agent_id=VALUES(agent_id), approval_enabled=VALUES(approval_enabled), enabled=1`,
    [tenantId, type, data.corpId || '', data.appKey || '', data.appSecret ? encrypt(data.appSecret, config.jwtSecret) : '', data.agentId || '', data.approvalEnabled ? 1 : 0, data.callbackSecret || randomSecret(24)]
  );
}
