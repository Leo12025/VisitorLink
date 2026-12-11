import { Body, Controller, Post } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { db } from '../common/db';
import { config } from '../config';
import { getGateway } from '../channels/channel.gateway';
import { bizError } from '../common/response';

@Controller('api/v1/auth')
export class AuthController {
  /** 微信登录演示：真实项目用 code 换 openid；本地开发可传 tenantCode + phone */
  @Post('wx-login')
  async wxLogin(@Body() body: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [body.tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    const tenant = tenants[0];
    const phone = body.phone || '13800000001';
    let person: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    if (!person.length) {
      // 访客首次登录自动建档
      await db.platformExecute('INSERT INTO person (tenant_id, name, phone, role, status) VALUES (?, ?, ?, 2, 1)', [tenant.id, body.name || '访客', phone]);
      person = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    }
    return this.sign(tenant.id, person[0]);
  }

  /** 钉钉/企微免登：code 换 userId，匹配本校教职工 */
  @Post('channel-login')
  async channelLogin(@Body() body: any) {
    const channel = body.channelType === 'dingtalk' || body.channelType === 'wecom' ? body.channelType : 'wxmini';
    const gw = getGateway(channel);
    const user = await gw.getUserByCode(body.code, body.tenantId);
    const rows: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND channel_uid = ?', [body.tenantId, user.userId]);
    if (!rows.length) bizError('账号未绑定本校人员，请联系管理员');
    return this.sign(Number(body.tenantId), rows[0]);
  }

  /** 管理后台账号密码登录（演示：手机号 + 角色） */
  @Post('admin-login')
  async adminLogin(@Body() body: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [body.tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    const rows: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ? AND role IN (3,4)', [tenants[0].id, body.phone]);
    if (!rows.length) bizError('管理员账号不存在');
    return this.sign(tenants[0].id, rows[0]);
  }

  private sign(tenantId: number, person: any) {
    const token = jwt.sign({ tenantId, userId: person.id, role: person.role, channel: 'wxmini' }, config.jwtSecret, { expiresIn: '12h' });
    return { token, user: { id: person.id, name: person.name, role: person.role, phone: person.phone }, tenantId };
  }
}
