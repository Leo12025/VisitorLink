import { db } from './db';
import { revokeOfflineCredentials } from './offline.service';

const STATUS = { PENDING: 1, READY: 2, REJECTED: 6 };

/** 查询指定邀约按 level 排序的最低待办审批（多级审批必须逐级处理） */
export async function lowestPendingApproval(tenantId: number, invitationId: number): Promise<any | null> {
  const rows: any[] = await db.platformQuery(
    'SELECT * FROM approval WHERE tenant_id = ? AND invitation_id = ? AND result = 0 ORDER BY level ASC, id ASC LIMIT 1',
    [tenantId, invitationId],
  );
  return rows[0] || null;
}

/** 单条审批通过后推进邀约状态：仍有待办则维持待审批，全部通过才置为待生效 */
export async function advanceApproval(tenantId: number, invitationId: number): Promise<number> {
  const pending: any[] = await db.platformQuery(
    'SELECT id FROM approval WHERE tenant_id = ? AND invitation_id = ? AND result = 0',
    [tenantId, invitationId],
  );
  const status = pending.length ? STATUS.PENDING : STATUS.READY;
  await db.platformExecute('UPDATE invitation SET status = ? WHERE tenant_id = ? AND id = ?', [status, tenantId, invitationId]);
  return status;
}

/** 驳回邀约：同步关闭其余待办，避免多级审批继续流转 */
export async function rejectApproval(tenantId: number, invitationId: number): Promise<void> {
  await db.platformExecute('UPDATE approval SET result = 2 WHERE tenant_id = ? AND invitation_id = ? AND result = 0', [tenantId, invitationId]);
  await db.platformExecute('UPDATE invitation SET status = ? WHERE tenant_id = ? AND id = ?', [STATUS.REJECTED, tenantId, invitationId]);
  await revokeOfflineCredentials(tenantId, { invitationId });
}
