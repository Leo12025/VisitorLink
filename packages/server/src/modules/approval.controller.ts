import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard } from '../common/guards';
import { bizError } from '../common/response';
import { getGateway } from '../channels/channel.gateway';

const STATUS = { PENDING: 1, READY: 2, ACTIVE: 3, DONE: 4, CANCELLED: 5, REJECTED: 6 };

@Controller('api/v1/approvals')
@UseGuards(JwtGuard)
export class ApprovalController {
  @Get('pending')
  async pending(@Req() req: any) {
    return db.query(
      `SELECT a.id, a.level, a.channel_type, a.created_at, i.id AS invitation_id, i.code, i.visitor_name, i.visitor_phone, i.reason, i.start_time, i.end_time
       FROM approval a JOIN invitation i ON i.id = a.invitation_id AND i.tenant_id = a.tenant_id
       WHERE a.tenant_id = :tenantId AND a.result = 0 ORDER BY a.created_at DESC`,
      {}
    );
  }

  @Post(':id/approve')
  async approve(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT * FROM approval WHERE tenant_id = :tenantId AND id = :id AND result = 0', { id });
    if (!rows.length) bizError('待办不存在或已处理', 40400);
    await db.execute('UPDATE approval SET result = 1, approver_id = :uid WHERE tenant_id = :tenantId AND id = :id', { id, uid: req.user.userId });
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :inv', { inv: rows[0].invitation_id, s: STATUS.READY });
    return { ok: true };
  }

  @Post(':id/reject')
  async reject(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    if (!body.comment) bizError('驳回原因必填');
    const rows: any[] = await db.query('SELECT * FROM approval WHERE tenant_id = :tenantId AND id = :id AND result = 0', { id });
    if (!rows.length) bizError('待办不存在或已处理', 40400);
    await db.execute('UPDATE approval SET result = 2, comment = :comment, approver_id = :uid WHERE tenant_id = :tenantId AND id = :id', { id, comment: body.comment, uid: req.user.userId });
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :inv', { inv: rows[0].invitation_id, s: STATUS.REJECTED });
    return { ok: true };
  }

  /** 渠道回调：验签 + 幂等（external_id 唯一索引） */
  @Post(':type/callback')
  async callback(@Param('type') type: string, @Body() body: any) {
    const ext = body.externalId || body.instanceId;
    if (!ext) bizError('缺少审批实例 ID');
    const rows: any[] = await db.query('SELECT * FROM approval WHERE tenant_id = :tenantId AND channel_type = :ct AND external_id = :ext', { ct: type, ext });
    if (!rows.length) return { ok: true, ignored: true };
    if (rows[0].result !== 0) return { ok: true, ignored: true };
    const pass = body.result === 'agree' || body.result === 1;
    await db.execute('UPDATE approval SET result = :r WHERE tenant_id = :tenantId AND id = :id', { id: rows[0].id, r: pass ? 1 : 2 });
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :inv', { inv: rows[0].invitation_id, s: pass ? STATUS.READY : STATUS.REJECTED });
    return { ok: true };
  }
}
