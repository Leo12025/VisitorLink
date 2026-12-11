import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { bizError } from '../common/response';
import { PlatformGuard } from '../common/guards';

@Controller('api/v1/platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  @Get('tenants')
  async list() {
    return db.platformQuery('SELECT id, name, short_name, code, brand_color, status, expire_at FROM tenant ORDER BY id');
  }

  @Post('tenants')
  async create(@Body() body: any) {
    if (!body.name || !body.code) bizError('名称和编码必填');
    const r = await db.platformExecute(
      'INSERT INTO tenant (name, short_name, code, brand_color, welcome_text, status) VALUES (?, ?, ?, ?, ?, 1)',
      [body.name, body.shortName || body.name, body.code, body.brandColor || '#14B8A6', body.welcomeText || '']
    );
    const tenantId = Number(r.insertId);
    await db.platformExecute('INSERT INTO rule (tenant_id, scope, need_approval, self_register_enabled, self_register_need_approval) VALUES (?, "tenant", 1, 1, 1)', [tenantId]);
    await db.platformExecute('INSERT INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (?, 1, "default", "教职工邀约入口", UUID())', [tenantId]);
    await db.platformExecute('INSERT INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (?, 2, "gate", "校门登记", UUID())', [tenantId]);
    return { id: tenantId };
  }

  @Put('tenants/:id/status')
  async status(@Param('id') id: string, @Body() body: any) {
    await db.platformExecute('UPDATE tenant SET status = ? WHERE id = ?', [body.status ? 1 : 0, id]);
    return { ok: true };
  }

  @Get('audit')
  async audit() {
    return db.platformQuery('SELECT tenant_id, actor_id, action, target, created_at FROM operation_log ORDER BY created_at DESC LIMIT 200');
  }
}
