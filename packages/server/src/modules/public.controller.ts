import { Controller, Get, Query } from '@nestjs/common';
import { db } from '../common/db';
import { hmac } from '../common/crypto';
import { bizError } from '../common/response';

/** 免登录公开接口：访客扫码专属码/固定码后进入，不暴露任何敏感字段 */
@Controller('api/v1/public')
export class PublicController {
  @Get('resolve-invite')
  async resolve(@Query('scene') scene: string) {
    const raw = Buffer.from(scene || '', 'base64url').toString('utf8');
    const parts = raw.split(':');
    const sign = parts.pop();
    const [type, tenantId, invitationCode] = parts;
    if (type !== 'single' || !tenantId || !invitationCode) bizError('无效的专属码');
    const rows: any[] = await db.platformQuery('SELECT * FROM invitation WHERE code = ? AND tenant_id = ?', [invitationCode, tenantId]);
    if (!rows.length) bizError('邀约不存在', 40400);
    if (hmac(rows[0].dedicated_secret || '', `single:${tenantId}:${invitationCode}`) !== sign) bizError('专属码签名无效');
    if ([4, 5, 6].includes(rows[0].status)) bizError('邀约已失效', 40900);
    await db.platformExecute('UPDATE invitation SET dedicated_scan_count = dedicated_scan_count + 1 WHERE id = ?', [rows[0].id]);
    const inv = rows[0];
    const tenant: any[] = await db.platformQuery('SELECT name, logo_url, brand_color, welcome_text FROM tenant WHERE id = ?', [tenantId]);
    return {
      tenant: tenant[0] || null,
      invitation: {
        id: inv.id, code: inv.code, visitor_name: inv.visitor_name, reason: inv.reason,
        start_time: inv.start_time, end_time: inv.end_time, status: inv.status, area_id: inv.area_id,
      },
    };
  }

  /** 固定访客码 scene 解析：供自助登记入口获取租户与 sceneId */
  @Get('resolve-entry')
  async entry(@Query('scene') scene: string) {
    // 固定码 scene 格式：visitor:{tenantId}:{sceneId}:{sign}
    const raw = Buffer.from(scene || '', 'base64url').toString('utf8');
    const parts = raw.split(':');
    const sign = parts.pop();
    const [type, tenantId, sceneId] = parts;
    if (type !== 'visitor' || !tenantId || !sceneId) bizError('无效的入口码');
    const rows: any[] = await db.platformQuery('SELECT secret, status FROM entry_code WHERE tenant_id = ? AND code_type = 2 AND scene_id = ?', [tenantId, sceneId]);
    if (!rows.length) bizError('入口码不存在', 40400);
    if (!rows[0].status) bizError('入口码已停用', 40900);
    if (hmac(rows[0].secret, `visitor:${tenantId}:${sceneId}`) !== sign) bizError('入口码签名无效');
    await db.platformExecute('UPDATE entry_code SET scan_count = scan_count + 1 WHERE tenant_id = ? AND scene_id = ? AND code_type = 2', [tenantId, sceneId]);
    const tenant: any[] = await db.platformQuery('SELECT name, code, logo_url, brand_color, welcome_text FROM tenant WHERE id = ?', [tenantId]);
    return { tenantId: Number(tenantId), sceneId, tenant: tenant[0] || null };
  }
}
