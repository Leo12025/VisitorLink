import { db } from './db';
import { getGateway } from '../channels/channel.gateway';

export interface NotifyVars { [key: string]: any }

function render(content: string, vars: NotifyVars): string {
  return String(content || '').replace(/\{\{(\w+)\}\}/g, (_m, key) => {
    const value = vars[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

/**
 * 按租户通知模板 + 已启用渠道发送消息。
 * 未配置渠道时回落到小程序桩通道，保证本地流程可验证且不影响主链路。
 */
export async function notify(
  tenantId: number,
  code: string,
  vars: NotifyVars,
  recipient = '',
): Promise<{ sent: number; channels: string[] }> {
  const templates: any[] = await db.platformQuery(
    'SELECT channel_type, content FROM notification_template WHERE tenant_id = ? AND code = ? AND enabled = 1',
    [tenantId, code],
  );
  if (!templates.length) return { sent: 0, channels: [] };

  const channels: any[] = await db.platformQuery(
    'SELECT channel_type, notify_enabled FROM channel_credential WHERE tenant_id = ? AND enabled = 1',
    [tenantId],
  );
  const types = channels.length
    ? channels.filter((c) => c.notify_enabled !== 0).map((c) => c.channel_type)
    : ['wxmini'];

  const sent: string[] = [];
  for (const type of types) {
    const tpl = templates.find((t) => t.channel_type === type) || templates.find((t) => t.channel_type === 'all');
    if (!tpl) continue;
    await getGateway(type).sendMessage(recipient, code, { content: render(tpl.content, vars) }, tenantId);
    sent.push(type);
  }
  return { sent: sent.length, channels: sent };
}
