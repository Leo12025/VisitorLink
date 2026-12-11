import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard, RolesGuard, Roles } from '../common/guards';
import { bizError } from '../common/response';
import { encodeScene } from '../common/crypto';
import { saveCredential } from '../channels/channel.gateway';

@Controller('api/v1/admin')
@UseGuards(JwtGuard, RolesGuard)
@Roles(3) // 管理接口默认仅租户管理员（role=3）；门岗只读台账见对应方法覆盖
export class AdminController {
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
  async addCode(@Body() body: any) {
    if (!body.sceneId || !body.sceneName) bizError('sceneId 与名称必填');
    await db.execute(
      'INSERT INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (:tenantId, 2, :sceneId, :sceneName, UUID())',
      { sceneId: body.sceneId, sceneName: body.sceneName }
    );
    return { ok: true };
  }

  @Post('entry-codes/:id/reset')
  async resetCode(@Param('id') id: string) {
    await db.execute('UPDATE entry_code SET secret = UUID(), reset_at = NOW() WHERE tenant_id = :tenantId AND id = :id', { id });
    return { ok: true };
  }

  @Put('channels')
  async channels(@Body() body: any) {
    const ctx = require('../common/tenant').currentTenant();
    await saveCredential(ctx.tenantId, body.channelType, body);
    return { ok: true };
  }

  @Get('channels')
  async listChannels() {
    const rows: any[] = await db.query('SELECT id, channel_type, corp_id, app_key, agent_id, approval_enabled, enabled FROM channel_credential WHERE tenant_id = :tenantId', {});
    return rows;
  }

  @Put('rules')
  async rules(@Body() body: any) {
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
    return { ok: true };
  }

  @Get('rules')
  async getRules() {
    const rows: any[] = await db.query('SELECT * FROM rule WHERE tenant_id = :tenantId AND scope = "tenant"', {});
    return rows[0] || null;
  }

  @Get('persons')
  async persons() {
    return db.query('SELECT id, name, phone, role, is_minor, status FROM person WHERE tenant_id = :tenantId ORDER BY id LIMIT 200', {});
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
    const total: any[] = await db.query('SELECT COUNT(*) AS c FROM invitation WHERE tenant_id = :tenantId', {});
    const today: any[] = await db.query('SELECT COUNT(*) AS c FROM invitation WHERE tenant_id = :tenantId AND DATE(created_at) = CURDATE()', {});
    const passed: any[] = await db.query('SELECT COUNT(*) AS c FROM access_log WHERE tenant_id = :tenantId AND result = 1', {});
    const pending: any[] = await db.query('SELECT COUNT(*) AS c FROM approval WHERE tenant_id = :tenantId AND result = 0', {});
    return { total: total[0].c, today: today[0].c, passed: passed[0].c, pending: pending[0].c };
  }
}
