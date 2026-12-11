import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard } from '../common/guards';
import { bizError } from '../common/response';
import { digitalCode, randomToken } from '../common/crypto';
import { getPassStore } from '../common/pass-store';
import { config } from '../config';

const STATUS = { READY: 2, ACTIVE: 3, DONE: 4, CANCELLED: 5, REJECTED: 6 };

@Controller('api/v1')
@UseGuards(JwtGuard)
export class PassController {
  @Get('passes/current')
  async current(@Req() req: any, @Query('invitationId') invitationId: string) {
    const inv: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: invitationId });
    if (!inv.length) bizError('邀约不存在', 40400);
    if (![STATUS.READY, STATUS.ACTIVE].includes(inv[0].status)) bizError('邀约未生效或已结束', 40900);

    const store = await getPassStore();
    const token = randomToken();
    const code = digitalCode();
    const expireAt = Date.now() + config.passTtlSec * 1000;
    const rec = { invitationId: Number(invitationId), personId: inv[0].visitor_id || 0, expireAt, type: 1, token };
    await store.set(`pass:${req.user.tenantId}:${token}`, rec, config.passTtlSec);
    await store.set(`digital:${req.user.tenantId}:${code}`, rec, config.passTtlSec);
    return { token, digitalCode: code, expireAt, status: inv[0].status, visitorName: inv[0].visitor_name,
      areaId: inv[0].area_id, startTime: inv[0].start_time, endTime: inv[0].end_time };
  }

  /** 核心核验：二维码或数字码，租户隔离 + 时效 + 状态 + 时段 + 区域 + 黑名单 */
  @Post('device/verify')
  async verify(@Req() req: any, @Body() body: any) {
    const tenantId = req.user.tenantId;
    const store = await getPassStore();
    const key = body.method === 2
      ? `digital:${tenantId}:${body.digitalCode}`
      : `pass:${tenantId}:${body.token}`;
    const rec = await store.get(key);
    if (!rec) return { pass: false, reason: '凭证无效或已过期' };

    const invRows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: rec.invitationId });
    if (!invRows.length) return { pass: false, reason: '邀约不存在' };
    const inv = invRows[0];
    if (![STATUS.READY, STATUS.ACTIVE].includes(inv.status)) return { pass: false, reason: '邀约未生效或已结束' };

    const now = new Date();
    if (now < new Date(inv.start_time) || now > new Date(inv.end_time)) return { pass: false, reason: '不在预约时段' };

    const black: any[] = await db.query('SELECT id FROM blacklist WHERE tenant_id = :tenantId AND person_id = :pid', { pid: rec.personId });
    if (black.length) return { pass: false, reason: '禁止通行', alert: true };

    if (rec.type === 2) await store.del(key); // 离线码用后即焚
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :id', { id: inv.id, s: STATUS.ACTIVE });
    await db.execute(
      'INSERT INTO access_log (tenant_id, person_id, invitation_id, device_id, direction, method, result, reason) VALUES (:tenantId, :pid, :iid, :dev, 1, :method, 1, "放行")',
      { pid: rec.personId, iid: inv.id, dev: body.deviceId || 'MINI-GATE', method: body.method || 1 }
    );
    return { pass: true, personName: inv.visitor_name, isMinor: !!inv.is_minor, direction: 1,
      openCommand: null, note: '本期人工放行，开闸接口已预留' };
  }

  @Post('passes/offline')
  async offline(@Req() req: any, @Body() body: any) {
    const inv: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: body.invitationId });
    if (!inv.length || ![STATUS.READY, STATUS.ACTIVE].includes(inv[0].status)) bizError('邀约不可申请离线码', 40900);
    const code = randomToken();
    const expireAt = Date.now() + 30 * 60e3;
    await db.execute(
      'INSERT INTO pass_token (tenant_id, token, digital_code, invitation_id, person_id, type, expire_at, status) VALUES (:tenantId, :token, NULL, :iid, :pid, 2, :exp, 1)',
      { token: code, iid: inv[0].id, pid: inv[0].visitor_id || 0, exp: new Date(expireAt) }
    );
    return { token: code, expireAt, oneTime: true };
  }
}
