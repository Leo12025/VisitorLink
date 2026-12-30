import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard } from '../common/guards';
import { PermissionGuard, RequirePermission, getEffectivePermissions } from '../common/permissions';
import { bizError } from '../common/response';
import { digitalCode, hmacHex, randomToken } from '../common/crypto';
import { audit } from '../common/audit.service';
import { getPassStore } from '../common/pass-store';
import { config } from '../config';
import { issueOfflineCredential, syncOfflinePackage, uploadOfflineLogs } from '../common/offline.service';
import { dbTimeToMs } from '../common/time';

const STATUS = { READY: 2, ACTIVE: 3, DONE: 4, CANCELLED: 5, REJECTED: 6 };

@Controller('api/v1')
@UseGuards(JwtGuard, PermissionGuard)
export class PassController {
  /** 获取动态凭证：仅邀约人/访客本人/管理员/门岗 */
  @Get('passes/current')
  async current(@Req() req: any, @Query('invitationId') invitationId: string) {
    const inv: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: invitationId });
    if (!inv.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, inv[0])) bizError('无权获取该邀约凭证', 40300);
    if (![STATUS.READY, STATUS.ACTIVE].includes(inv[0].status)) bizError('邀约未生效或已结束', 40900);

    const store = await getPassStore();
    const token = randomToken();
    const code = digitalCode();
    const expireAt = Date.now() + config.passTtlSec * 1000;
    const rec = { invitationId: Number(invitationId), personId: inv[0].visitor_id || 0, expireAt, type: 1, token };
    await store.set(`pass:${req.user.tenantId}:${token}`, rec, config.passTtlSec);
    await store.set(`digital:${req.user.tenantId}:${code}`, rec, config.passTtlSec);
    return {
      token, digitalCode: code, expireAt, status: inv[0].status, visitorName: inv[0].visitor_name,
      areaId: inv[0].area_id, startTime: inv[0].start_time, endTime: inv[0].end_time,
      watermark: `${new Date().toLocaleString('zh-CN')} · ${this.maskName(inv[0].visitor_name)}`,
    };
  }

  /** 核心核验：二维码/数字码 + 租户 + 设备 + 时效 + 状态 + 时段 + 区域 + 黑名单 + 防暴破 */
  @Post('device/verify')
  @RequirePermission('pass.verify')
  async verify(@Req() req: any, @Body() body: any) {
    const tenantId = req.user.tenantId;
    const deviceId = String(body.deviceId || '');
    if (!deviceId) return { pass: false, reason: '缺少核验设备 ID', appointment: null };

    // 设备存在性与归属校验
    const dev: any[] = await db.query('SELECT * FROM device WHERE tenant_id = :tenantId AND id = :dev AND status = 1', { dev: deviceId });
    if (!dev.length) return { pass: false, reason: '核验设备未登记或已停用', appointment: null };

    // 数字码防暴破：按 租户+设备 计数，失败 5 次锁定 15 分钟
    const clientKey = `dev:${deviceId}`;
    const locked = await this.checkLock(tenantId, clientKey);
    if (locked) return { pass: false, reason: `失败次数过多，请 ${locked} 分钟后重试`, appointment: null };

    const isDigital = body.method === 2;
    const key = isDigital ? `digital:${tenantId}:${body.digitalCode}` : `pass:${tenantId}:${body.token}`;
    const rec = await (await getPassStore()).get(key);
    if (isDigital && !rec) await this.recordFailure(tenantId, clientKey);

    if (!rec) return { pass: false, reason: '凭证无效或已过期', appointment: null };

    const invRows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: rec.invitationId });
    if (!invRows.length) { if (isDigital) await this.recordFailure(tenantId, clientKey); return { pass: false, reason: '邀约不存在', appointment: null }; }
    const inv = invRows[0];
    const appointment = await this.appointmentOf(inv, dev[0]);
    if (![STATUS.READY, STATUS.ACTIVE].includes(inv.status)) { if (isDigital) await this.recordFailure(tenantId, clientKey); return { pass: false, reason: '邀约未生效或已结束', appointment }; }

    // 时段校验：DATETIME 以 +08:00 解析，避免服务器时区偏差
    const now = Date.now();
    const start = dbTimeToMs(inv.start_time);
    const end = dbTimeToMs(inv.end_time);
    if (now < start || now > end) { if (isDigital) await this.recordFailure(tenantId, clientKey); return { pass: false, reason: '不在预约时段', appointment }; }

    // 区域权限：设备区域需在邀约授权区域内（支持同区域或授权区域的子区域）
    if (inv.area_id && dev[0].area_id && inv.area_id !== dev[0].area_id) {
      const allowed: any[] = await db.query(
        'SELECT id FROM area WHERE tenant_id = :tenantId AND id = :devArea AND (parent_id = :invArea OR id = :invArea)',
        { devArea: dev[0].area_id, invArea: inv.area_id }
      );
      if (!allowed.length) { if (isDigital) await this.recordFailure(tenantId, clientKey); return { pass: false, reason: '区域无权通行', appointment }; }
    }

    const phoneHash = hmacHex(config.jwtSecret, inv.visitor_phone || '');
    const black: any[] = await db.query(
      'SELECT id FROM blacklist WHERE tenant_id = :tenantId AND (person_id = :pid OR phone_hash = :ph)',
      { pid: rec.personId || 0, ph: phoneHash },
    );
    if (black.length) {
      await audit(tenantId, req.user.userId, 'verify.blocked', String(inv.id), { deviceId, method: body.method || 1 });
      return { pass: false, reason: '禁止通行', alert: true, appointment };
    }

    // 成功：清除失败计数；数字码与离线码用后即焚
    await db.execute('DELETE FROM verify_attempt WHERE tenant_id = :tenantId AND client_key = :ck', { tenantId, ck: clientKey });
    if (isDigital || rec.type === 2) await (await getPassStore()).del(key);
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :id', { id: inv.id, s: STATUS.ACTIVE });
    await db.execute(
      'INSERT INTO access_log (tenant_id, person_id, invitation_id, device_id, direction, method, result, reason) VALUES (:tenantId, :pid, :iid, :dev, 1, :method, 1, ?)'.replace('?', "'放行'"),
      { pid: rec.personId, iid: inv.id, dev: deviceId, method: body.method || 1 }
    );
    return { pass: true, personName: inv.visitor_name, isMinor: !!inv.is_minor, direction: 1,
      openCommand: null, note: '本期人工放行，开闸接口已预留', appointment };
  }

  /** 签发一次性离线通行凭证（RSA 签名，断网可由门岗本地验签） */
  @Post('passes/offline')
  async offline(@Req() req: any, @Body() body: any) {
    const inv: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id: body.invitationId });
    if (!inv.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, inv[0])) bizError('无权申请该邀约离线码', 40300);
    return issueOfflineCredential(Number(req.user.tenantId), Number(body.invitationId), '*', 60);
  }

  /** 门岗联网预同步：下发公钥、有效离线码索引、撤销列表与黑名单快照 */
  @Post('device/offline-sync')
  @RequirePermission('pass.verify')
  async offlineSync(@Req() req: any, @Body() body: any) {
    return syncOfflinePackage(Number(req.user.tenantId), String(body.deviceId || ''));
  }

  /** 恢复联网后批量补传离线核验日志 */
  @Post('device/offline-upload')
  @RequirePermission('pass.verify')
  async offlineUpload(@Req() req: any, @Body() body: any) {
    return uploadOfflineLogs(Number(req.user.tenantId), String(body.deviceId || ''), body.logs || []);
  }

  /** 组装门岗核验页展示的预约信息 */
  private async appointmentOf(inv: any, dev?: any) {
    const areaRows = inv.area_id
      ? await db.query<any[]>('SELECT name FROM area WHERE tenant_id = :tenantId AND id = :id', { id: inv.area_id })
      : [];
    const inviterRows = inv.inviter_id
      ? await db.query<any[]>('SELECT name, phone FROM person WHERE tenant_id = :tenantId AND id = :id', { id: inv.inviter_id })
      : [];
    return {
      code: inv.code,
      visitorName: inv.visitor_name,
      visitorPhone: inv.visitor_phone,
      reason: inv.reason,
      startTime: inv.start_time,
      endTime: inv.end_time,
      areaId: inv.area_id,
      areaName: areaRows[0]?.name || (dev?.area_id ? `区域 ${dev.area_id}` : '未指定'),
      deviceName: dev?.name || '',
      inviterName: inviterRows[0]?.name || '',
      inviterPhone: inviterRows[0]?.phone || '',
      isMinor: !!inv.is_minor,
      source: inv.source,
      needApproval: !!inv.need_approval,
      status: inv.status,
    };
  }

  private async canAccess(req: any, inv: any): Promise<boolean> {
    const perms = await getEffectivePermissions(Number(req.user.tenantId), Number(req.user.role), Number(req.user.userId || 0));
    if (perms.has('invite.proxy') || perms.has('pass.verify')) return true;
    if (inv.inviter_id === req.user.userId || inv.visitor_id === req.user.userId) return true;
    const me: any[] = await db.query('SELECT phone FROM person WHERE tenant_id = :tenantId AND id = :uid', { uid: req.user.userId });
    return !!me[0] && me[0].phone === inv.visitor_phone;
  }
  private maskName(name: string): string {
    if (!name) return '';
    return name.length <= 1 ? '*' : name[0] + '*'.repeat(name.length - 1);
  }
  private async checkLock(tenantId: number, ck: string): Promise<number> {
    const rows: any[] = await db.platformQuery('SELECT fail_count, locked_until FROM verify_attempt WHERE tenant_id = ? AND client_key = ?', [tenantId, ck]);
    if (!rows.length || !rows[0].locked_until) return 0;
    const remain = new Date(rows[0].locked_until).getTime() - Date.now();
    if (remain <= 0) {
      await db.platformExecute('DELETE FROM verify_attempt WHERE tenant_id = ? AND client_key = ?', [tenantId, ck]);
      return 0;
    }
    return Math.ceil(remain / 60000);
  }
  private async recordFailure(tenantId: number, ck: string) {
    await db.platformExecute(
      `INSERT INTO verify_attempt (tenant_id, client_key, fail_count) VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE fail_count = fail_count + 1,
         locked_until = CASE WHEN fail_count + 1 >= ${config.verify.maxFailures} THEN DATE_ADD(NOW(), INTERVAL ${config.verify.lockMinutes} MINUTE) ELSE locked_until END`,
      [tenantId, ck]
    );
  }
}
