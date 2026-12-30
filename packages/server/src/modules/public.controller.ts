import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { db } from '../common/db';
import { hmac } from '../common/crypto';
import { bizError } from '../common/response';
import { audit } from '../common/audit.service';
import { notify } from '../common/notification.service';

/** 免登录公开接口：访客扫码专属码/固定码后进入，不暴露任何敏感字段 */
@Controller('api/v1/public')
export class PublicController {
  /** 登录页租户选择列表：只返回身份与品牌字段，不返回任何敏感配置 */
  @Get('tenants')
  async tenants(@Query('keyword') keyword?: string) {
    const kw = (keyword || '').trim();
    const rows: any[] = await db.platformQuery(
      `SELECT code, name, short_name, logo_url, brand_color
       FROM tenant
       WHERE status = 1 AND (? = '' OR code LIKE ? OR name LIKE ? OR short_name LIKE ?)
       ORDER BY id LIMIT 50`,
      [kw, `%${kw}%`, `%${kw}%`, `%${kw}%`]
    );
    return rows.map((t) => ({
      code: t.code,
      name: t.name,
      shortName: t.short_name || t.name,
      logoUrl: t.logo_url || '',
      brandColor: t.brand_color || '#0f766e',
    }));
  }

  /** 登录页按学校编码读取公开品牌信息，不返回任何敏感配置 */
  @Get('tenant-brand')
  async tenantBrand(@Query('tenantCode') tenantCode: string) {
    const code = (tenantCode || '').trim();
    if (!code) bizError('缺少学校编码', 40001);
    const rows: any[] = await db.platformQuery(
      'SELECT code, name, short_name, logo_url, brand_color, welcome_text FROM tenant WHERE code = ? AND status = 1',
      [code]
    );
    if (!rows.length) bizError('学校不存在或已停用', 40400);
    const t = rows[0];
    return {
      code: t.code,
      name: t.name,
      shortName: t.short_name || t.name,
      logoUrl: t.logo_url || '',
      brandColor: t.brand_color || '#0f766e',
      welcomeText: t.welcome_text || '',
    };
  }

  @Get('resolve-invite')
  async resolve(@Query('scene') scene: string, @Query('phone') phone?: string) {
    const raw = Buffer.from(scene || '', 'base64url').toString('utf8');
    const parts = raw.split(':');
    const sign = parts.pop();
    const [type, tenantId, invitationCode] = parts;
    if (type !== 'single' || !tenantId || !invitationCode) bizError('无效的专属码');
    const rows: any[] = await db.platformQuery('SELECT * FROM invitation WHERE code = ? AND tenant_id = ?', [invitationCode, tenantId]);
    if (!rows.length) bizError('邀约不存在', 40400);
    if (hmac(rows[0].dedicated_secret || '', `single:${tenantId}:${invitationCode}`) !== sign) bizError('专属码签名无效');
    if ([4, 5, 6].includes(rows[0].status)) bizError('邀约已失效', 40900);
    const inv = rows[0];
    // 手机号校验：转发给他人时无法冒领（扫码页登录后传入）
    if (phone && phone !== inv.visitor_phone) bizError('手机号与邀约访客不匹配，无法领取通行码', 40300);
    await db.platformExecute('UPDATE invitation SET dedicated_scan_count = dedicated_scan_count + 1 WHERE id = ?', [rows[0].id]);
    const tenant: any[] = await db.platformQuery('SELECT name, logo_url, brand_color, welcome_text FROM tenant WHERE id = ?', [tenantId]);
    return {
      tenant: tenant[0] || null,
      needPhoneVerify: !phone,
      invitation: {
        id: inv.id, code: inv.code, visitor_name: inv.visitor_name, reason: inv.reason,
        start_time: inv.start_time, end_time: inv.end_time, status: inv.status, area_id: inv.area_id,
      },
    };
  }

  /** 固定码 scene 解析：visitor 供访客自助登记，invite 供校内员工扫码进入工作台 */
  @Get('resolve-entry')
  async entry(@Query('scene') scene: string) {
    // 固定码 scene 格式：{visitor|invite}:{tenantId}:{sceneId}:{sign}，type 参与 HMAC 防止跨类型冒用
    const raw = Buffer.from(scene || '', 'base64url').toString('utf8');
    const parts = raw.split(':');
    const sign = parts.pop();
    const [type, tenantId, sceneId] = parts;
    if (!['visitor', 'invite'].includes(type) || !tenantId || !sceneId) bizError('无效的入口码');
    const codeType = type === 'invite' ? 1 : 2;
    const rows: any[] = await db.platformQuery(
      'SELECT secret, status FROM entry_code WHERE tenant_id = ? AND code_type = ? AND scene_id = ?',
      [tenantId, codeType, sceneId]
    );
    if (!rows.length) bizError('入口码不存在', 40400);
    if (!rows[0].status) bizError('入口码已停用', 40900);
    if (hmac(rows[0].secret, `${type}:${tenantId}:${sceneId}`) !== sign) bizError('入口码签名无效');
    await db.platformExecute(
      'UPDATE entry_code SET scan_count = scan_count + 1 WHERE tenant_id = ? AND scene_id = ? AND code_type = ?',
      [tenantId, sceneId, codeType]
    );
    const tenant: any[] = await db.platformQuery('SELECT name, code, logo_url, brand_color, welcome_text FROM tenant WHERE id = ?', [tenantId]);
    return {
      tenantId: Number(tenantId), sceneId, entryType: type,
      audience: type === 'invite' ? 'employee' : 'visitor',
      tenant: tenant[0] || null,
    };
  }
  /** 监护人确认：免登录，凭手机号 + 验证码（演示码 123456，生产接短信服务） */
  @Post('guardian-confirm/:id')
  async guardianConfirm(@Param('id') id: string, @Body() body: any) {
    const rows: any[] = await db.platformQuery(
      'SELECT * FROM invitation WHERE id = ? AND is_minor = 1 AND guardian_status = 1', [id]
    );
    if (!rows.length) bizError('待确认记录不存在或已确认', 40400);
    const inv = rows[0];
    if (body.phone !== inv.guardian_phone) bizError('监护人手机号不匹配', 40300);
    if (body.code !== inv.guardian_token) bizError('验证码错误');
    const tenantId = inv.tenant_id;
    await db.platformExecute('UPDATE invitation SET guardian_status = 2, status = ? WHERE id = ? AND tenant_id = ?',
      [inv.need_approval ? 1 : 2, id, tenantId]);
    let guardian: any[] = await db.platformQuery('SELECT id FROM person WHERE tenant_id = ? AND phone = ?', [tenantId, inv.guardian_phone]);
    if (!guardian.length) {
      await db.platformExecute('INSERT INTO person (tenant_id, name, phone, role, status) VALUES (?, ?, ?, 5, 1)', [tenantId, inv.guardian_name, inv.guardian_phone]);
      guardian = await db.platformQuery('SELECT id FROM person WHERE tenant_id = ? AND phone = ?', [tenantId, inv.guardian_phone]);
    }
    await db.platformExecute('UPDATE invitation SET guardian_id = ? WHERE id = ? AND tenant_id = ?', [guardian[0].id, id, tenantId]);
    if (inv.need_approval) {
      const exists: any[] = await db.platformQuery('SELECT id FROM approval WHERE tenant_id = ? AND invitation_id = ?', [tenantId, id]);
      if (!exists.length) await db.platformExecute('INSERT INTO approval (tenant_id, invitation_id, level, approver_id, result) VALUES (?, ?, 1, 1, 0)', [tenantId, id]);
    }
    await audit(tenantId, null, 'guardian.confirm', String(id), { phone: inv.guardian_phone });
    try {
      await notify(tenantId, 'guardian_confirmed', {
        guardianName: inv.guardian_name || '监护人', visitorName: inv.visitor_name,
      }, String(inv.guardian_phone || ''));
    } catch (e: any) { console.warn(`[notify] guardian_confirmed 发送失败：${e.message}`); }
    return { ok: true, status: inv.need_approval ? 1 : 2 };
  }

}
