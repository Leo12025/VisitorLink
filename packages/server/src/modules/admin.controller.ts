import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { db } from '../common/db';
import { JwtGuard, RolesGuard, Roles } from '../common/guards';
import { bizError } from '../common/response';
import { encrypt, hmacHex, randomSecret, encodeScene } from '../common/crypto';
import { audit } from '../common/audit.service';
import { config } from '../config';
import { getGateway, saveCredential } from '../channels/channel.gateway';

@Controller('api/v1/admin')
@UseGuards(JwtGuard, RolesGuard)
@Roles(3) // 管理接口默认仅租户管理员（role=3）；门岗只读台账见对应方法覆盖
export class AdminController {
  private normalizeRole(value: any) {
    const role = Number(value);
    if (![1, 3, 4].includes(role)) bizError('角色仅支持教职工、租户管理员或门岗', 40001);
    return role;
  }

  private normalizePassword(value: any) {
    const password = String(value || '');
    if (password.length < 6) bizError('密码至少 6 位', 40001);
    return password;
  }

  private async assertPhoneAvailable(phone: string, excludeId = 0) {
    const rows: any[] = await db.query(
      'SELECT id FROM person WHERE tenant_id = :tenantId AND phone = :phone AND id <> :excludeId LIMIT 1',
      { phone, excludeId }
    );
    if (rows.length) bizError('该手机号已在本校人员中存在', 40900);
  }

  private async getPerson(id: string) {
    const rows: any[] = await db.query(
      'SELECT id, name, phone, role, status FROM person WHERE tenant_id = :tenantId AND id = :id LIMIT 1',
      { id }
    );
    if (!rows.length) bizError('人员不存在', 40400);
    return rows[0];
  }

  private assertNotSelf(req: any, target: any) {
    if (Number(target.id) === Number(req.user?.userId)) {
      bizError('不可修改当前登录账号的角色或状态，请由其他管理员操作', 40300);
    }
  }

  private normalizeLogoUrl(value: any) {
    const url = String(value || '').trim();
    if (!url) return '';
    if (url.length > 255) bizError('Logo 地址不能超过 255 个字符', 40001);
    if (!/^(https?:\/\/|\/)/.test(url)) bizError('Logo 地址需以 http(s):// 或 / 开头', 40001);
    return url;
  }

  private normalizeBrandColor(value: any) {
    const color = String(value || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) bizError('品牌色需为 #RRGGBB 格式', 40001);
    return color;
  }

  private normalizeWelcomeText(value: any) {
    const text = String(value || '').trim();
    if (text.length > 255) bizError('简介不能超过 255 个字符', 40001);
    return text;
  }

  private async currentBranding() {
    const rows: any[] = await db.query(
      'SELECT name, short_name, code, logo_url, brand_color, welcome_text FROM tenant WHERE id = :tenantId LIMIT 1',
      {}
    );
    if (!rows.length) bizError('租户不存在', 40400);
    const t = rows[0];
    return {
      name: t.name,
      shortName: t.short_name || t.name,
      code: t.code,
      logoUrl: t.logo_url || '',
      brandColor: t.brand_color || '#14B8A6',
      welcomeText: t.welcome_text || '',
    };
  }

  @Get('entry-codes')
  async codes() {
    const rows: any[] = await db.query('SELECT * FROM entry_code WHERE tenant_id = :tenantId ORDER BY code_type, scene_id', {});
    const tenant: any[] = await db.query('SELECT code FROM tenant WHERE id = :tenantId', {});
    return rows.map((r) => ({
      id: r.id, tenant_id: r.tenant_id, code_type: r.code_type, scene_id: r.scene_id,
      scene_name: r.scene_name, status: r.status, scan_count: r.scan_count, reset_at: r.reset_at,
      scene: encodeScene(`${r.code_type === 1 ? 'invite' : 'visitor'}:${r.tenant_id}:${r.scene_id}`, r.secret),
      tenantCode: tenant[0]?.code,
    }));
  }

  @Post('entry-codes')
  async addCode(@Req() req: any, @Body() body: any) {
    if (!body.sceneId || !body.sceneName) bizError('sceneId 与名称必填');
    await db.execute(
      'INSERT INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (:tenantId, 2, :sceneId, :sceneName, UUID())',
      { sceneId: body.sceneId, sceneName: body.sceneName }
    );
    await audit(req.user.tenantId, req.user.userId, 'entry_code.create', body.sceneId, { sceneName: body.sceneName });
    return { ok: true };
  }

  @Post('entry-codes/:id/reset')
  async resetCode(@Req() req: any, @Param('id') id: string) {
    await db.execute('UPDATE entry_code SET secret = UUID(), reset_at = NOW() WHERE tenant_id = :tenantId AND id = :id', { id });
    await audit(req.user.tenantId, req.user.userId, 'entry_code.reset', id);
    return { ok: true };
  }

  @Put('channels')
  async channels(@Req() req: any, @Body() body: any) {
    await saveCredential(req.user.tenantId, body.channelType, body);
    await audit(req.user.tenantId, req.user.userId, 'channel.config', body.channelType, {
      approvalEnabled: !!body.approvalEnabled, notifyEnabled: body.notifyEnabled !== false,
    });
    return { ok: true };
  }

  @Post('channels/test')
  async testChannel(@Req() req: any, @Body() body: any) {
    const type = body.channelType || 'dingtalk';
    const result = await getGateway(type).testConnection(req.user.tenantId);
    await audit(req.user.tenantId, req.user.userId, 'channel.test', type, result);
    return result;
  }

  @Get('channels')
  async listChannels() {
    const rows: any[] = await db.query(
      'SELECT id, channel_type, corp_id, app_key, agent_id, approval_process_code, approval_template_id, approval_enabled, notify_enabled, enabled FROM channel_credential WHERE tenant_id = :tenantId',
      {}
    );
    return rows;
  }

  @Put('rules')
  async rules(@Req() req: any, @Body() body: any) {
    // 同时接受 camelCase 与 snake_case，避免前后端字段命名不一致导致 NULL/500
    const pick = (camel: string, snake: string, fallback: any) =>
      body[camel] !== undefined ? body[camel] : (body[snake] !== undefined ? body[snake] : fallback);
    await db.execute(
      `UPDATE rule SET max_count = :maxCount, max_days = :maxDays, need_approval = :needApproval,
        self_register_enabled = :selfEnabled, self_register_need_approval = :selfNeedApproval
       WHERE tenant_id = :tenantId AND scope = 'tenant'`,
      {
        maxCount: pick('maxCount', 'max_count', 10),
        maxDays: pick('maxDays', 'max_days', 7),
        needApproval: pick('needApproval', 'need_approval', 1) ? 1 : 0,
        selfEnabled: pick('selfRegisterEnabled', 'self_register_enabled', 1) ? 1 : 0,
        selfNeedApproval: pick('selfRegisterNeedApproval', 'self_register_need_approval', 1) ? 1 : 0,
      }
    );
    await audit(req.user.tenantId, req.user.userId, 'rule.update', 'tenant', body);
    return { ok: true };
  }

  @Get('rules')
  async getRules() {
    const rows: any[] = await db.query('SELECT * FROM rule WHERE tenant_id = :tenantId AND scope = "tenant"', {});
    return rows[0] || null;
  }

  @Get('persons')
  async persons() {
    return db.query(
      'SELECT id, name, phone, role, is_minor, status, created_at FROM person WHERE tenant_id = :tenantId ORDER BY id LIMIT 200',
      {}
    );
  }

  @Post('persons')
  async createPerson(@Req() req: any, @Body() body: any) {
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const role = this.normalizeRole(body.role);
    const password = this.normalizePassword(body.password);
    const status = Number(body.status ?? 1) === 0 ? 0 : 1;
    if (!name || !phone) bizError('姓名和手机号必填', 40001);
    await this.assertPhoneAvailable(phone);
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.execute(
      `INSERT INTO person (tenant_id, name, phone, role, status, password_hash)
       VALUES (:tenantId, :name, :phone, :role, :status, :passwordHash)`,
      { name, phone, role, status, passwordHash }
    );
    await audit(req.user.tenantId, req.user.userId, 'person.create', String(result.insertId), { role, phone, status });
    return { id: Number(result.insertId) };
  }

  @Put('persons/:id')
  async updatePerson(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const target = await this.getPerson(id);
    const role = body.role !== undefined ? this.normalizeRole(body.role) : Number(target.role);
    const status = body.status !== undefined ? (Number(body.status) === 0 ? 0 : 1) : Number(target.status);
    if (role !== Number(target.role) || status !== Number(target.status)) this.assertNotSelf(req, target);
    const name = body.name !== undefined ? String(body.name || '').trim() : target.name;
    const phone = body.phone !== undefined ? String(body.phone || '').trim() : target.phone;
    if (!name || !phone) bizError('姓名和手机号不能为空', 40001);
    await this.assertPhoneAvailable(phone, Number(id));
    await db.execute(
      'UPDATE person SET name = :name, phone = :phone, role = :role, status = :status WHERE tenant_id = :tenantId AND id = :id',
      { name, phone, role, status, id }
    );
    await audit(req.user.tenantId, req.user.userId, 'person.update', id, { role, status, name, phone });
    return { ok: true };
  }

  @Post('persons/:id/status')
  async setPersonStatus(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const target = await this.getPerson(id);
    this.assertNotSelf(req, target);
    const status = Number(body.status) === 0 ? 0 : 1;
    await db.execute('UPDATE person SET status = :status WHERE tenant_id = :tenantId AND id = :id', { status, id });
    await audit(req.user.tenantId, req.user.userId, 'person.status', id, { status });
    return { ok: true };
  }

  @Post('persons/:id/reset-password')
  async resetPersonPassword(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.getPerson(id);
    const passwordHash = await bcrypt.hash(this.normalizePassword(body.password), 10);
    await db.execute('UPDATE person SET password_hash = :passwordHash WHERE tenant_id = :tenantId AND id = :id', { passwordHash, id });
    await audit(req.user.tenantId, req.user.userId, 'person.password.reset', id);
    return { ok: true };
  }

  @Get('branding')
  async branding() {
    return this.currentBranding();
  }

  @Put('branding')
  async updateBranding(@Req() req: any, @Body() body: any) {
    const current = await this.currentBranding();
    const logoUrl = body.logoUrl !== undefined
      ? this.normalizeLogoUrl(body.logoUrl)
      : (body.logo_url !== undefined ? this.normalizeLogoUrl(body.logo_url) : current.logoUrl);
    const brandColor = body.brandColor !== undefined
      ? this.normalizeBrandColor(body.brandColor)
      : (body.brand_color !== undefined ? this.normalizeBrandColor(body.brand_color) : current.brandColor);
    const welcomeText = body.welcomeText !== undefined
      ? this.normalizeWelcomeText(body.welcomeText)
      : (body.welcome_text !== undefined ? this.normalizeWelcomeText(body.welcome_text) : current.welcomeText);
    await db.execute(
      'UPDATE tenant SET logo_url = :logoUrl, brand_color = :brandColor, welcome_text = :welcomeText WHERE id = :tenantId',
      { logoUrl, brandColor, welcomeText }
    );
    await audit(req.user.tenantId, req.user.userId, 'branding.update', 'tenant', { logoUrl, brandColor, welcomeText });
    return { ok: true };
  }

  @Get('areas')
  async areas() {
    return db.query('SELECT * FROM area WHERE tenant_id = :tenantId', {});
  }

  @Get('invitations')
  async invitations(@Query() q: any) {
    const rows: any[] = await db.query('SELECT * FROM invitation WHERE tenant_id = :tenantId ORDER BY created_at DESC LIMIT 200', {});
    return q.status ? rows.filter((r) => r.status === Number(q.status)) : rows;
  }

  @Get('logs')
  @Roles(3, 4) // 门岗可只读通行台账
  async logs() {
    return db.query('SELECT * FROM access_log WHERE tenant_id = :tenantId ORDER BY created_at DESC LIMIT 200', {});
  }

  @Get('dashboard')
  async dashboard() {
    const [total, today, passed, pending, denied, blacklist, feedback, scans, trend] = await Promise.all([
      db.query<any[]>('SELECT COUNT(*) AS c FROM invitation WHERE tenant_id = :tenantId', {}),
      db.query<any[]>('SELECT COUNT(*) AS c FROM invitation WHERE tenant_id = :tenantId AND DATE(created_at) = CURDATE()', {}),
      db.query<any[]>('SELECT COUNT(*) AS c FROM access_log WHERE tenant_id = :tenantId AND result = 1', {}),
      db.query<any[]>('SELECT COUNT(*) AS c FROM approval WHERE tenant_id = :tenantId AND result = 0', {}),
      db.query<any[]>('SELECT COUNT(*) AS c FROM access_log WHERE tenant_id = :tenantId AND result = 0 AND DATE(created_at) = CURDATE()', {}),
      db.query<any[]>('SELECT COUNT(*) AS c FROM blacklist WHERE tenant_id = :tenantId', {}),
      db.query<any[]>('SELECT AVG(score) AS avg_score, COUNT(*) AS c FROM feedback WHERE tenant_id = :tenantId', {}),
      db.query<any[]>(
        `SELECT (SELECT IFNULL(SUM(scan_count), 0) FROM entry_code WHERE tenant_id = :tenantId)
              + (SELECT IFNULL(SUM(dedicated_scan_count), 0) FROM invitation WHERE tenant_id = :tenantId) AS c`,
        {},
      ),
      db.query<any[]>(
        `SELECT DATE(created_at) AS day, COUNT(*) AS c FROM invitation
         WHERE tenant_id = :tenantId AND created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
         GROUP BY DATE(created_at) ORDER BY day`,
        {},
      ),
    ]);
    return {
      total: Number(total[0].c), today: Number(today[0].c), passed: Number(passed[0].c),
      pending: Number(pending[0].c), deniedToday: Number(denied[0].c), blacklistCount: Number(blacklist[0].c),
      avgScore: feedback[0].avg_score === null ? 0 : Number(feedback[0].avg_score),
      feedbackCount: Number(feedback[0].c), scanCount: Number(scans[0].c),
      trend: trend.map((r) => ({ day: String(r.day).slice(0, 10), count: Number(r.c) })),
    };
  }

  @Get('operation-logs')
  async operationLogs(@Query('action') action?: string) {
    const rows: any[] = await db.query(
      'SELECT id, actor_id, action, target, detail, created_at FROM operation_log WHERE tenant_id = :tenantId ORDER BY created_at DESC LIMIT 200',
      {},
    );
    return action ? rows.filter((r) => r.action === action) : rows;
  }

  @Get('blacklist')
  async blacklist() {
    return db.query(
      'SELECT id, person_id, phone_hash, reason, created_at FROM blacklist WHERE tenant_id = :tenantId ORDER BY created_at DESC LIMIT 200',
      {},
    );
  }

  @Post('blacklist')
  async addBlacklist(@Req() req: any, @Body() body: any) {
    const phone = String(body.phone || '').trim();
    const personId = body.personId || body.person_id || null;
    if (!phone && !personId) bizError('手机号或人员 ID 至少填一项');
    const phoneHash = phone ? hmacHex(config.jwtSecret, phone) : null;
    await db.execute(
      'INSERT INTO blacklist (tenant_id, person_id, phone_hash, reason) VALUES (:tenantId, :pid, :ph, :reason)',
      { pid: personId, ph: phoneHash, reason: String(body.reason || '').slice(0, 255) },
    );
    await audit(req.user.tenantId, req.user.userId, 'blacklist.create', phone ? `phone:${phone.slice(-4)}` : `person:${personId}`, { reason: body.reason || '' });
    return { ok: true };
  }

  @Delete('blacklist/:id')
  async removeBlacklist(@Req() req: any, @Param('id') id: string) {
    await db.execute('DELETE FROM blacklist WHERE tenant_id = :tenantId AND id = :id', { id });
    await audit(req.user.tenantId, req.user.userId, 'blacklist.remove', id);
    return { ok: true };
  }

  @Get('notification-templates')
  async templates() {
    return db.query('SELECT id, channel_type, code, content, enabled FROM notification_template WHERE tenant_id = :tenantId ORDER BY channel_type, code', {});
  }

  @Put('notification-templates')
  async saveTemplate(@Req() req: any, @Body() body: any) {
    const channelType = body.channelType || body.channel_type || 'all';
    if (!body.code || !body.content) bizError('code 与 content 必填');
    await db.execute(
      `INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
       VALUES (:tenantId, :ct, :code, :content, :enabled)
       ON DUPLICATE KEY UPDATE content = VALUES(content), enabled = VALUES(enabled)`,
      { ct: channelType, code: body.code, content: String(body.content).slice(0, 1000), enabled: body.enabled === false ? 0 : 1 },
    );
    await audit(req.user.tenantId, req.user.userId, 'notification_template.save', `${channelType}:${body.code}`);
    return { ok: true };
  }

  @Post('notification-templates/:id/toggle')
  async toggleTemplate(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT id, enabled FROM notification_template WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('模板不存在', 40400);
    const enabled = rows[0].enabled ? 0 : 1;
    await db.execute('UPDATE notification_template SET enabled = :enabled WHERE tenant_id = :tenantId AND id = :id', { id, enabled });
    await audit(req.user.tenantId, req.user.userId, 'notification_template.toggle', id, { enabled });
    return { ok: true, enabled };
  }

  @Get('open-api-credentials')
  async openCredentials() {
    return db.query(
      'SELECT id, app_key, enabled, last_used_at, created_at FROM open_api_credential WHERE tenant_id = :tenantId ORDER BY created_at DESC',
      {},
    );
  }

  @Post('open-api-credentials')
  async createOpenCredential(@Req() req: any) {
    const appKey = `vl_${randomSecret(8)}`;
    const appSecret = randomSecret(24);
    const r: any = await db.execute(
      'INSERT INTO open_api_credential (tenant_id, app_key, app_secret_hash, app_secret_enc, enabled) VALUES (:tenantId, :key, :hash, :enc, 1)',
      { key: appKey, hash: hmacHex(appSecret, config.jwtSecret), enc: encrypt(appSecret, config.jwtSecret) },
    );
    await audit(req.user.tenantId, req.user.userId, 'open_api_credential.create', appKey);
    return { id: Number(r.insertId), appKey, appSecret };
  }

  @Post('open-api-credentials/:id/reset')
  async resetOpenCredential(@Req() req: any, @Param('id') id: string) {
    const rows: any[] = await db.query('SELECT id FROM open_api_credential WHERE tenant_id = :tenantId AND id = :id', { id });
    if (!rows.length) bizError('开放接口密钥不存在', 40400);
    const appSecret = randomSecret(24);
    await db.execute(
      'UPDATE open_api_credential SET app_secret_hash = :hash, app_secret_enc = :enc WHERE tenant_id = :tenantId AND id = :id',
      { id, hash: hmacHex(appSecret, config.jwtSecret), enc: encrypt(appSecret, config.jwtSecret) },
    );
    await audit(req.user.tenantId, req.user.userId, 'open_api_credential.reset', id);
    return { ok: true, appSecret };
  }

  @Put('open-api-credentials/:id/status')
  async toggleOpenCredential(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await db.execute('UPDATE open_api_credential SET enabled = :enabled WHERE tenant_id = :tenantId AND id = :id', { id, enabled: body.enabled ? 1 : 0 });
    await audit(req.user.tenantId, req.user.userId, 'open_api_credential.status', id, { enabled: !!body.enabled });
    return { ok: true };
  }
}
