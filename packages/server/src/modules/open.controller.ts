import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { bizError } from '../common/response';
import { randomSecret } from '../common/crypto';
import { OpenApiGuard } from '../common/open-api.guard';
import { audit } from '../common/audit.service';

/** 校方系统开放接口：独立于租户 JWT，使用 AppKey/HMAC 鉴权 */
@Controller('api/v1/open/v1')
@UseGuards(OpenApiGuard)
export class OpenController {
  @Get('visits')
  async visits(@Req() req: any) {
    return db.platformQuery(
      `SELECT i.code, i.visitor_name, i.start_time, i.end_time, i.status, a.created_at, a.result
       FROM invitation i LEFT JOIN access_log a ON a.invitation_id = i.id AND a.tenant_id = i.tenant_id
       WHERE i.tenant_id = ? ORDER BY i.created_at DESC LIMIT 200`,
      [req.openTenantId],
    );
  }

  @Post('invitations')
  async createInvitation(@Req() req: any, @Body() body: any) {
    if (!body.visitorName || !body.visitorPhone) bizError('visitorName 与 visitorPhone 必填');
    const now = new Date();
    const start = body.startTime ? new Date(body.startTime) : now;
    const end = body.endTime ? new Date(body.endTime) : new Date(now.getTime() + 2 * 3600e3);
    const needApproval = body.needApproval === undefined ? 1 : (body.needApproval ? 1 : 0);
    const code = 'OPEN' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    const r: any = await db.platformExecute(
      `INSERT INTO invitation
        (tenant_id, code, dedicated_secret, source, visitor_name, visitor_phone, area_id, reason,
         start_time, end_time, need_approval, status)
       VALUES (?, ?, ?, 3, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.openTenantId, code, randomSecret(16), body.visitorName, body.visitorPhone,
        body.areaId || null, body.reason || '校方系统创建', start, end, needApproval,
        needApproval ? 1 : 2,
      ],
    );
    const invitationId = Number(r.insertId);
    if (needApproval) {
      await db.platformExecute(
        'INSERT INTO approval (tenant_id, invitation_id, level, approver_id, result) VALUES (?, ?, 1, 1, 0)',
        [req.openTenantId, invitationId],
      );
    }
    await audit(req.openTenantId, null, 'open_api.invitation.create', String(invitationId), { code });
    return { id: invitationId, code };
  }
}
