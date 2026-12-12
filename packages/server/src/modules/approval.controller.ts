import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard, RolesGuard, Roles } from '../common/guards';
import { bizError } from '../common/response';
import { getGateway } from '../channels/channel.gateway';
import { audit } from '../common/audit.service';
import { notify } from '../common/notification.service';

const STATUS = { PENDING: 1, READY: 2, ACTIVE: 3, DONE: 4, CANCELLED: 5, REJECTED: 6 };

@Controller('api/v1/approvals')
@UseGuards(JwtGuard, RolesGuard)
export class ApprovalController {
  @Get('pending')
  async pending(@Req() req: any) {
    return db.query(
      `SELECT a.id, a.level, a.channel_type, a.created_at, i.id AS invitation_id, i.code, i.visitor_name, i.visitor_phone, i.reason, i.start_time, i.end_time
       FROM approval a JOIN invitation i ON i.id = a.invitation_id AND i.tenant_id = a.tenant_id
       WHERE a.tenant_id = :tenantId AND a.result = 0
         AND NOT (:role = 3 AND i.inviter_id = :uid)
       ORDER BY a.created_at DESC`,
      { uid: req.user.userId, role: req.user.role }
    );
  }

  @Post(':id/approve')
  @Roles(3, 4) // 仅管理员/门岗可审批
  async approve(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT * FROM approval WHERE tenant_id = :tenantId AND id = :id AND result = 0', { id });
    if (!rows.length) bizError('待办不存在或已处理', 40400);
    await this.assertNotSelf(req.user, rows[0]);
    await db.execute('UPDATE approval SET result = 1, approver_id = :uid WHERE tenant_id = :tenantId AND id = :id', { id, uid: req.user.userId });
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :inv', { inv: rows[0].invitation_id, s: STATUS.READY });
    await this.finish(req.user, rows[0], id, 'approved', '通过');
    return { ok: true };
  }

  @Post(':id/reject')
  @Roles(3, 4)
  async reject(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    if (!body.comment) bizError('驳回原因必填');
    const rows: any[] = await db.query('SELECT * FROM approval WHERE tenant_id = :tenantId AND id = :id AND result = 0', { id });
    if (!rows.length) bizError('待办不存在或已处理', 40400);
    await this.assertNotSelf(req.user, rows[0]);
    await db.execute('UPDATE approval SET result = 2, comment = :comment, approver_id = :uid WHERE tenant_id = :tenantId AND id = :id', { id, comment: body.comment, uid: req.user.userId });
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :inv', { inv: rows[0].invitation_id, s: STATUS.REJECTED });
    await this.finish(req.user, rows[0], id, 'rejected', `驳回：${body.comment}`);
    return { ok: true };
  }

  /** 内控：管理员不可审批自己发起的邀约 */
  private async assertNotSelf(user: any, approval: any) {
    const inv: any[] = await db.query(
      'SELECT inviter_id FROM invitation WHERE tenant_id = :tenantId AND id = :id',
      { id: approval.invitation_id },
    );
    if (inv.length && Number(inv[0].inviter_id) === Number(user.userId)) {
      bizError('不可审批自己发起的邀约，请联系其他管理员或门岗', 40300);
    }
  }

  private async finish(user: any, approval: any, approvalId: string, action: string, result: string) {
    const inv: any[] = await db.query(
      'SELECT visitor_name, visitor_phone FROM invitation WHERE tenant_id = :tenantId AND id = :id',
      { id: approval.invitation_id },
    );
    await audit(user.tenantId, user.userId, `approval.${action}`, approvalId, {
      invitationId: approval.invitation_id, level: approval.level,
    });
    try {
      await notify(user.tenantId, 'approval_result', {
        visitorName: inv[0]?.visitor_name || '', result,
      }, String(inv[0]?.visitor_phone || ''));
    } catch (e: any) { console.warn(`[notify] approval_result 发送失败：${e.message}`); }
  }
}
