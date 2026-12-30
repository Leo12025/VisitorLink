import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { db } from '../common/db';
import { bizError } from '../common/response';
import { PlatformGuard } from '../common/guards';
import { audit } from '../common/audit.service';
import { createTenantAdmin, initializeTenantBasics } from '../common/tenant-init';
import { publicSmsSettings, saveSmsSettings, sendVisitorLoginCode } from '../common/sms.service';
import { digitalCode } from '../common/crypto';

const TENANT_TEXT_COLUMNS: Record<string, string> = {
  name: 'name', shortName: 'short_name', code: 'code', domain: 'domain',
  wxAppid: 'wx_appid', logoUrl: 'logo_url', brandColor: 'brand_color', welcomeText: 'welcome_text',
};

@Controller('api/v1/platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  private actor(req: any) {
    return req.platformUser?.adminId || req.platformUser?.userId || 0;
  }

  @Get('tenants')
  async list() {
    return db.platformQuery(
      'SELECT id, name, short_name, code, domain, wx_appid, logo_url, brand_color, welcome_text, plan_id, status, expire_at, created_at FROM tenant ORDER BY id',
    );
  }

  @Post('tenants')
  async create(@Req() req: any, @Body() body: any) {
    if (!body.name || !body.code) bizError('名称和编码必填');
    if (body.brandColor && !/^#[0-9a-fA-F]{6}$/.test(body.brandColor)) bizError('品牌色需为 #RRGGBB 格式', 40001);
    if (body.logoUrl && !/^(https?:\/\/|\/)/.test(body.logoUrl)) bizError('Logo 地址需以 http(s):// 或 / 开头', 40001);
    const r = await db.platformExecute(
      `INSERT INTO tenant (name, short_name, code, domain, wx_appid, logo_url, brand_color, welcome_text, plan_id, expire_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [body.name, body.shortName || body.name, body.code, body.domain || null, body.wxAppid || null,
        body.logoUrl || null, body.brandColor || '#14B8A6', body.welcomeText || '', body.planId || null, body.expireAt || null],
    );
    const tenantId = Number(r.insertId);
    const admin = body.admin || (body.adminName || body.adminPhone || body.adminPassword
      ? { name: body.adminName, phone: body.adminPhone, password: body.adminPassword } : undefined);
    await initializeTenantBasics(tenantId, admin);
    await audit(tenantId, this.actor(req), 'platform.tenant.create', String(tenantId), { code: body.code, hasAdmin: !!admin });
    return { id: tenantId, adminCreated: !!admin };
  }

  @Put('tenants/:id')
  async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const rows: any[] = await db.platformQuery('SELECT id FROM tenant WHERE id = ?', [id]);
    if (!rows.length) bizError('租户不存在', 40400);
    const sets: string[] = [];
    const values: any[] = [];
    for (const [key, col] of Object.entries(TENANT_TEXT_COLUMNS)) {
      if (body[key] !== undefined) {
        const val = String(body[key] || '').trim();
        if (col === 'code' && !val) bizError('学校编码不能为空', 40001);
        if (col === 'name' && !val) bizError('学校名称不能为空', 40001);
        if (col === 'brand_color' && val && !/^#[0-9a-fA-F]{6}$/.test(val)) bizError('品牌色需为 #RRGGBB 格式', 40001);
        if (col === 'logo_url' && val && !/^(https?:\/\/|\/)/.test(val)) bizError('Logo 地址需以 http(s):// 或 / 开头', 40001);
        sets.push(`${col} = ?`);
        values.push(val || (col === 'code' || col === 'name' ? val : null));
      }
    }
    if (body.planId !== undefined) { sets.push('plan_id = ?'); values.push(body.planId || null); }
    if (body.expireAt !== undefined) { sets.push('expire_at = ?'); values.push(body.expireAt || null); }
    if (body.status !== undefined) { sets.push('status = ?'); values.push(body.status ? 1 : 0); }
    if (!sets.length) bizError('未提供需要更新的字段', 40001);
    await db.platformExecute(`UPDATE tenant SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
    await audit(id, this.actor(req), 'platform.tenant.update', id, { fields: sets });
    return { ok: true };
  }

  @Put('tenants/:id/status')
  async status(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await db.platformExecute('UPDATE tenant SET status = ? WHERE id = ?', [body.status ? 1 : 0, id]);
    await audit(id, this.actor(req), 'platform.tenant.status', id, { enabled: !!body.status });
    return { ok: true };
  }

  @Get('tenants/:id/admins')
  async admins(@Param('id') id: string) {
    return db.platformQuery(
      'SELECT id, name, phone, status, created_at FROM person WHERE tenant_id = ? AND role = 3 ORDER BY id',
      [id],
    );
  }

  @Post('tenants/:id/admin')
  async addAdmin(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const tenant: any[] = await db.platformQuery('SELECT id FROM tenant WHERE id = ?', [id]);
    if (!tenant.length) bizError('租户不存在', 40400);
    const personId = await createTenantAdmin(Number(id), body);
    await audit(id, this.actor(req), 'platform.tenant.admin.create', String(personId), { phone: body.phone });
    return { id: personId };
  }

  @Post('tenants/:id/admin/reset-password')
  async resetAdminPassword(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const password = String(body.password || '');
    if (password.length < 6) bizError('密码至少 6 位', 40001);
    const where = body.personId ? 'id = ?' : 'phone = ?';
    const target = body.personId || body.phone;
    if (!target) bizError('请提供管理员人员 ID 或手机号', 40001);
    const rows: any[] = await db.platformQuery(`SELECT id FROM person WHERE tenant_id = ? AND role = 3 AND ${where}`, [id, target]);
    if (!rows.length) bizError('租户管理员不存在', 40400);
    const hash = await bcrypt.hash(password, 10);
    await db.platformExecute('UPDATE person SET password_hash = ?, status = 1 WHERE tenant_id = ? AND role = 3 AND id = ?', [hash, id, rows[0].id]);
    await audit(id, this.actor(req), 'platform.tenant.admin.reset_password', String(rows[0].id));
    return { ok: true };
  }

  @Get('sms-config')
  async smsConfig() {
    return publicSmsSettings();
  }

  @Put('sms-config')
  async updateSmsConfig(@Req() req: any, @Body() body: any) {
    const saved = await saveSmsSettings(body);
    await audit(0, this.actor(req), 'platform.sms.config', 'sms', { provider: saved.provider, enabled: saved.enabled });
    return saved;
  }

  @Post('sms-config/test')
  async testSmsConfig(@Req() req: any, @Body() body: any) {
    const phone = String(body.phone || '').trim();
    if (!phone) bizError('请输入测试手机号', 40001);
    const result = await sendVisitorLoginCode(phone, digitalCode());
    await audit(0, this.actor(req), 'platform.sms.test', phone, { mode: result.mode });
    return { ok: true, ...result };
  }

  @Get('audit')
  async audit() {
    return db.platformQuery('SELECT tenant_id, actor_id, action, target, created_at FROM operation_log ORDER BY created_at DESC LIMIT 200');
  }
}
