import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard } from '../common/guards';
import { PermissionGuard, RequirePermission, getEffectivePermissions } from '../common/permissions';
import { bizError } from '../common/response';
import { hmac, randomSecret } from '../common/crypto';
import { getGateway } from '../channels/channel.gateway';
import { evaluateRule } from '../common/rule.engine';
import { currentTenant } from '../common/tenant';
import { audit } from '../common/audit.service';
import { notify } from '../common/notification.service';
import { revokeOfflineCredentials } from '../common/offline.service';

const STATUS = { DRAFT: 0, PENDING: 1, READY: 2, ACTIVE: 3, DONE: 4, CANCELLED: 5, REJECTED: 6 };

@Controller('api/v1')
@UseGuards(JwtGuard, PermissionGuard)
export class InvitationController {
  @Post('invitations')
  @RequirePermission('invite.create', 'invite.proxy')
  async create(@Req() req: any, @Body() body: any) {
    const code = 'INV' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    const now = new Date();
    const start = body.startTime ? new Date(body.startTime) : now;
    const end = body.endTime ? new Date(body.endTime) : new Date(now.getTime() + 2 * 3600e3);
    // 规则引擎：人数/时长/特殊区域 自动升级特殊申请
    const ruleResult = await evaluateRule(req.user.tenantId, {
      visitorCount: body.visitorCount, start, end, areaId: body.areaId,
      baseNeedApproval: body.needApproval === undefined ? undefined : !!body.needApproval,
    });
    const needApproval = ruleResult.needApproval ? 1 : 0;
    const status = needApproval ? STATUS.PENDING : STATUS.READY;

    await db.execute(
      `INSERT INTO invitation
        (tenant_id, code, dedicated_secret, source, inviter_id, visitor_name, visitor_phone,
         area_id, reason, start_time, end_time, need_approval, is_special, status, is_minor)
       VALUES (:tenantId, :code, :secret, 1, :inviter, :visitorName, :visitorPhone,
         :areaId, :reason, :start, :end, :needApproval, :isSpecial, :status, :isMinor)`,
      { code, secret: randomSecret(16), inviter: req.user.userId, visitorName: body.visitorName,
        visitorPhone: body.visitorPhone, areaId: body.areaId || null, reason: body.reason || '',
        start, end, needApproval, isSpecial: ruleResult.isSpecial ? 1 : 0, status,
        isMinor: body.isMinor ? 1 : 0 }
    );
    const rows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND code = :code', { code });
    const inv = rows[0];

    if (needApproval) {
      await db.execute(
        'INSERT INTO approval (tenant_id, invitation_id, level, approver_id, result) VALUES (:tenantId, :invId, 1, :approver, 0)',
        { invId: inv.id, approver: req.user.role === 3 ? 0 : req.user.userId }
      );
      // 特殊申请追加本级租户管理员级审批（动态取本校管理员，避免固定 ID 指向他校）
      if (ruleResult.isSpecial) {
        const admins: any[] = await db.query(
          'SELECT id FROM person WHERE tenant_id = :tenantId AND role = 3 AND status = 1 ORDER BY id LIMIT 1', {}
        );
        await db.execute(
          'INSERT INTO approval (tenant_id, invitation_id, level, approver_id, result) VALUES (:tenantId, :invId, 2, :approver, 0)',
          { invId: inv.id, approver: admins[0]?.id || req.user.userId }
        );
      }
      // 渠道审批待办（按租户已配置渠道推送）
      const channels: any[] = await db.query('SELECT channel_type, approval_enabled FROM channel_credential WHERE tenant_id = :tenantId AND enabled = 1 AND approval_enabled = 1', {});
      for (const ch of channels) {
        const ext = await getGateway(ch.channel_type).createApprovalTodo(String(req.user.userId), inv.id, req.user.tenantId);
        await db.execute('UPDATE approval SET channel_type = :ct, external_id = :ext WHERE tenant_id = :tenantId AND invitation_id = :invId', { ct: ch.channel_type, ext });
      }
    }
    await audit(req.user.tenantId, req.user.userId, 'invitation.create', String(inv.id), {
      code: inv.code, needApproval, isSpecial: inv.is_special,
    });
    await this.safeNotify(req.user.tenantId, 'invitation_created', {
      visitorName: inv.visitor_name, reason: inv.reason, startTime: inv.start_time, endTime: inv.end_time,
    }, String(inv.visitor_id || inv.visitor_phone));
    if (inv.is_minor) {
      await this.safeNotify(req.user.tenantId, 'guardian_required', {
        guardianName: inv.guardian_name || '监护人', visitorName: inv.visitor_name, code: inv.guardian_token || '',
      }, String(inv.guardian_phone || ''));
    }
    return inv;
  }

  @Get('invitations/mine')
  async mine(@Req() req: any, @Query() q: any) {
    return db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND inviter_id = :uid ORDER BY created_at DESC LIMIT 100', { uid: req.user.userId });
  }

  @Get('invitations/invited')
  async invited(@Req() req: any) {
    const person: any[] = await db.query('SELECT phone FROM person WHERE tenant_id = :tenantId AND id = :uid', { uid: req.user.userId });
    return db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND visitor_phone = :phone ORDER BY created_at DESC LIMIT 100', { phone: person[0]?.phone });
  }

  /** 判断当前用户是否可操作该邀约：具备全校查看/核验权限者，或邀约人/访客本人 */
  private async canAccess(req: any, inv: any): Promise<boolean> {
    const perms = await getEffectivePermissions(Number(req.user.tenantId), Number(req.user.role), Number(req.user.userId || 0));
    if (perms.has('invite.proxy') || perms.has('pass.verify')) return true;
    if (inv.inviter_id === req.user.userId) return true;
    if (inv.visitor_id === req.user.userId) return true;
    const me: any[] = await db.query('SELECT phone FROM person WHERE tenant_id = :tenantId AND id = :uid', { uid: req.user.userId });
    return !!me[0] && me[0].phone === inv.visitor_phone;
  }

  @Post('invitations/:id/cancel')
  async cancel(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT status, inviter_id, visitor_id, visitor_phone FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, rows[0])) bizError('无权操作该邀约', 40300);
    if (![STATUS.PENDING, STATUS.READY].includes(rows[0].status)) bizError('当前状态不可撤销', 40900);
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :id', { id, s: STATUS.CANCELLED });
    await revokeOfflineCredentials(Number(req.user.tenantId), { invitationId: Number(id) });
    await audit(req.user.tenantId, req.user.userId, 'invitation.cancel', id);
    return { ok: true };
  }

  /** 单次邀约专属码：仅邀约人/管理员可生成 */
  @Get('invitations/:id/dedicated-code')
  @RequirePermission('invite.create', 'invite.proxy')
  async dedicatedCode(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, rows[0])) bizError('无权获取该邀约专属码', 40300);
    const inv = rows[0];
    const payload = `single:${req.user.tenantId}:${inv.code}`;
    const sign = hmac(inv.dedicated_secret || '', payload);
    const scene = Buffer.from(`${payload}:${sign}`).toString('base64url');
    return { scene, path: 'pages/visitor/invitation', invitationCode: inv.code };
  }

  @Post('invitations/:id/dedicated-code/reset')
  @RequirePermission('invite.create', 'invite.proxy')
  async resetDedicated(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT inviter_id, visitor_id, visitor_phone FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, rows[0])) bizError('无权重置该邀约专属码', 40300);
    const secret = randomSecret(16);
    await db.execute('UPDATE invitation SET dedicated_secret = :secret WHERE tenant_id = :tenantId AND id = :id', { id, secret });
    return { ok: true };
  }

  /** 专属码解析：访客扫码进小程序/H5，必须免登录可达；只返回脱敏字段 */
  @Get('invitations/resolve')
  async resolve(@Query('scene') scene: string) {
    const raw = Buffer.from(scene, 'base64url').toString('utf8');
    const parts = raw.split(':');
    const sign = parts.pop();
    const [type, tenantId, invitationCode] = parts;
    if (type !== 'single') bizError('无效的专属码');
    const rows: any[] = await db.platformQuery('SELECT * FROM invitation WHERE code = ? AND tenant_id = ?', [invitationCode, tenantId]);
    if (!rows.length) bizError('邀约不存在', 40400);
    if (hmac(rows[0].dedicated_secret || '', `single:${tenantId}:${invitationCode}`) !== sign) bizError('专属码签名无效');
    if ([STATUS.CANCELLED, STATUS.REJECTED, STATUS.DONE].includes(rows[0].status)) bizError('邀约已失效', 40900);
    await db.platformExecute('UPDATE invitation SET dedicated_scan_count = dedicated_scan_count + 1 WHERE id = ?', [rows[0].id]);
    const inv = rows[0];
    // 脱敏：不泄露 dedicated_secret / guardian 信息
    return { tenantId: Number(tenantId), invitation: {
      id: inv.id, code: inv.code, visitor_name: inv.visitor_name, reason: inv.reason,
      start_time: inv.start_time, end_time: inv.end_time, status: inv.status, area_id: inv.area_id
    } };
  }

  /** 自助登记：支持未成年人由监护人协助 */
  @Post('visits/self-register')
  async selfRegister(@Req() req: any, @Body() body: any) {
    const isMinor = body.isMinor ? 1 : 0;
    if (isMinor && (!body.guardianName || !body.guardianPhone || !body.guardianRelation)) {
      bizError('未成年人需填写监护人姓名、手机号与关系');
    }
    const rule: any[] = await db.query('SELECT self_register_enabled, self_register_need_approval FROM rule WHERE tenant_id = :tenantId AND scope = "tenant"', {});
    if (rule.length && !rule[0].self_register_enabled) bizError('本学校未开放自助登记', 40300);

    const now = new Date();
    const start = body.startTime ? new Date(body.startTime) : now;
    const end = body.endTime ? new Date(body.endTime) : new Date(now.getTime() + 2 * 3600e3);
    const evaluated = await evaluateRule(currentTenant().tenantId, {
      start, end, areaId: body.areaId, baseNeedApproval: !!(rule.length ? rule[0].self_register_need_approval : 1),
    });
    const needApproval = evaluated.needApproval ? 1 : 0;
    const code = 'SELF' + Date.now().toString(36).toUpperCase();
    await db.execute(
      `INSERT INTO invitation
        (tenant_id, code, dedicated_secret, source, scene_id, visitor_name, visitor_phone,
         is_minor, guardian_name, guardian_phone, guardian_relation, guardian_status, guardian_token,
         area_id, reason, start_time, end_time, need_approval, is_special, status)
       VALUES (:tenantId, :code, :secret, 2, :sceneId, :visitorName, :visitorPhone,
         :isMinor, :guardianName, :guardianPhone, :guardianRelation, :guardianStatus, :guardianToken,
         :areaId, :reason, :start, :end, :needApproval, :isSpecial, :status)`,
      { code, secret: randomSecret(16), sceneId: body.sceneId || 'gate', visitorName: body.visitorName,
        visitorPhone: body.visitorPhone, isMinor, guardianName: body.guardianName || null,
        guardianPhone: body.guardianPhone || null, guardianRelation: body.guardianRelation || null,
        guardianStatus: isMinor ? 1 : 0, guardianToken: isMinor ? '123456' : null,
        areaId: body.areaId || null, reason: body.reason || '自助登记', start, end,
        needApproval, isSpecial: evaluated.isSpecial ? 1 : 0,
        status: isMinor ? 7 /* 待监护人确认 */ : (needApproval ? STATUS.PENDING : STATUS.READY) }
    );
    const rows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND code = :code', { code });
    const inv = rows[0];
    await audit(req.user.tenantId, req.user.userId, 'self_register.create', String(inv.id), { code, isMinor });
    await this.safeNotify(req.user.tenantId, 'invitation_created', {
      visitorName: inv.visitor_name, reason: inv.reason, startTime: inv.start_time, endTime: inv.end_time,
    }, String(inv.visitor_phone));
    if (isMinor) {
      await this.safeNotify(req.user.tenantId, 'guardian_required', {
        guardianName: inv.guardian_name || '监护人', visitorName: inv.visitor_name, code: inv.guardian_token || '',
      }, String(inv.guardian_phone || ''));
    }
    return inv;
  }

  @Post('visits/:id/checkout')
  async checkout(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, rows[0])) bizError('无权签离该邀约', 40300);
    if (![STATUS.READY, STATUS.ACTIVE, STATUS.PENDING].includes(rows[0].status)) bizError('当前状态不可签离', 40900);
    await db.execute('UPDATE invitation SET status = :s WHERE tenant_id = :tenantId AND id = :id', { id, s: STATUS.DONE });
    await db.execute('UPDATE pass_token SET status = 3 WHERE tenant_id = :tenantId AND invitation_id = :id', { id });
    await revokeOfflineCredentials(Number(req.user.tenantId), { invitationId: Number(id) });
    await audit(req.user.tenantId, req.user.userId, 'visit.checkout', id);
    await this.safeNotify(req.user.tenantId, 'checkout_done', { visitorName: rows[0].visitor_name }, String(rows[0].visitor_phone));
    return { ok: true };
  }

  /** 签离后的服务评价：同一邀约只允许一份，重复提交视为更新 */
  @Post('feedback')
  async feedback(@Req() req: any, @Body() body: any) {
    const id = body.invitationId;
    const score = Number(body.score);
    if (!id || !Number.isInteger(score) || score < 1 || score > 5) bizError('请提供有效的邀约与 1-5 分评价');
    const rows: any[] = await db.query('SELECT id, inviter_id, visitor_id, visitor_phone, status FROM invitation WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('邀约不存在', 40400);
    if (!await this.canAccess(req, rows[0])) bizError('无权评价该邀约', 40300);
    if (rows[0].status !== STATUS.DONE) bizError('请先签离后再评价', 40900);
    const existing: any[] = await db.query(
      'SELECT id FROM feedback WHERE tenant_id = :tenantId AND invitation_id = :id ORDER BY id DESC LIMIT 1', { id }
    );
    const comment = String(body.comment || '').slice(0, 500);
    await audit(req.user.tenantId, req.user.userId, 'feedback.submit', String(id), { score, updated: !!existing.length });
    if (existing.length) {
      await db.execute('UPDATE feedback SET score = :score, comment = :comment, person_id = :uid WHERE tenant_id = :tenantId AND id = :fid',
        { fid: existing[0].id, score, comment, uid: req.user.userId });
      return { ok: true, id: existing[0].id, updated: true };
    }
    const r: any = await db.execute(
      'INSERT INTO feedback (tenant_id, invitation_id, person_id, score, comment) VALUES (:tenantId, :id, :uid, :score, :comment)',
      { id, score, comment, uid: req.user.userId }
    );
    return { ok: true, id: Number(r.insertId), updated: false };
  }

  private async safeNotify(tenantId: number, code: string, vars: any, recipient: string) {
    try { await notify(tenantId, code, vars, recipient); }
    catch (e: any) { console.warn(`[notify] ${code} 发送失败：${e.message}`); }
  }
}
