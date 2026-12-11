import { db } from './db';

export type AuditDetail = Record<string, any>;

/** 统一操作审计写入：平台动作 tenantId 传 0，租户动作传实际 tenantId */
export async function audit(
  tenantId: number | string,
  actorId: number | string | null | undefined,
  action: string,
  target = '',
  detail: AuditDetail = {},
): Promise<void> {
  let json = '{}';
  try { json = JSON.stringify(detail || {}); } catch { json = '{}'; }
  await db.platformExecute(
    'INSERT INTO operation_log (tenant_id, actor_id, action, target, detail) VALUES (?, ?, ?, ?, ?)',
    [Number(tenantId) || 0, actorId ? Number(actorId) : null, action, String(target || '').slice(0, 128), json],
  );
}
