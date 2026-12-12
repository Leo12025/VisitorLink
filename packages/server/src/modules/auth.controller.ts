import { Body, Controller, Post } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import * as bcrypt from 'bcryptjs';
import { db } from '../common/db';
import { config } from '../config';
import { getGateway } from '../channels/channel.gateway';
import { bizError } from '../common/response';

@Controller('api/v1/auth')
export class AuthController {
  /** 微信登录：真实项目用 code 换 openid；本地开发用 tenantCode + phone */
  @Post('wx-login')
  async wxLogin(@Body() body: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [body.tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    const tenant = tenants[0];
    const phone = body.phone || '13800000001';
    let person: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    if (!person.length) {
      await db.platformExecute('INSERT INTO person (tenant_id, name, phone, role, status) VALUES (?, ?, ?, 2, 1)', [tenant.id, body.name || '访客', phone]);
      person = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    }
    return this.sign(tenant.id, person[0]);
  }

  /**
   * 钉钉/企微免登：tenantId 一律由服务端根据 corpId + channel_type 推导，忽略请求体 tenantId。
   * 防止伪造任意租户身份。
   */
  @Post('channel-login')
  async channelLogin(@Body() body: any) {
    const channel = body.channelType === 'dingtalk' || body.channelType === 'wecom' ? body.channelType : 'wxmini';
    let tenantId: number | null = null;

    if (body.corpId || body.corpid) {
      const cred: any[] = await db.platformQuery(
        'SELECT tenant_id FROM channel_credential WHERE channel_type = ? AND corp_id = ? AND enabled = 1',
        [channel, body.corpId || body.corpid]
      );
      if (!cred.length) bizError('未找到该企业对应的租户配置', 40300);
      tenantId = cred[0].tenant_id;
    } else if (channel === 'wxmini' && body.tenantCode) {
      const t: any[] = await db.platformQuery('SELECT id FROM tenant WHERE code = ? AND status = 1', [body.tenantCode]);
      if (!t.length) bizError('租户不存在或已停用', 40300);
      tenantId = t[0].id;
    } else {
      bizError('缺少 corpId 或 tenantCode，无法推导租户');
    }

    const gw = getGateway(channel);
    const user = await gw.getUserByCode(body.code, tenantId);
    const rows: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND channel_uid = ?', [tenantId, user.userId]);
    if (!rows.length) bizError('账号未绑定本校人员，请联系管理员', 40300);
    return this.sign(tenantId, rows[0]);
  }

  /** 管理后台登录：租户编码 + 管理手机号 + 密码（bcrypt 校验） */
  @Post('admin-login')
  async adminLogin(@Body() body: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [body.tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    const rows: any[] = await db.platformQuery(
      'SELECT * FROM person WHERE tenant_id = ? AND phone = ? AND role IN (3,4) AND status = 1',
      [tenants[0].id, body.phone]
    );
    if (!rows.length) bizError('管理员账号不存在或已停用');
    if (!rows[0].password_hash) bizError('该账号未设置密码，请联系平台管理员', 40300);
    const ok = await bcrypt.compare(body.password || '', rows[0].password_hash);
    if (!ok) bizError('密码错误', 40100);
    return this.sign(tenants[0].id, rows[0]);
  }

  /** 员工轻量网页端登录：租户编码 + 手机号 + 密码（仅 role=1） */
  @Post('employee-login')
  async employeeLogin(@Body() body: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [body.tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    const rows: any[] = await db.platformQuery(
      'SELECT * FROM person WHERE tenant_id = ? AND phone = ? AND role = 1 AND status = 1',
      [tenants[0].id, body.phone]
    );
    if (!rows.length) bizError('员工账号不存在或已停用');
    if (!rows[0].password_hash) bizError('该账号未设置密码，请联系管理员', 40300);
    const ok = await bcrypt.compare(body.password || '', rows[0].password_hash);
    if (!ok) bizError('密码错误', 40100);
    return this.sign(tenants[0].id, rows[0]);
  }

  private sign(tenantId: number, person: any) {
    const token = jwt.sign(
      { tenantId, userId: person.id, role: person.role, channel: 'wxmini' },
      config.jwtSecret,
      { expiresIn: '12h', issuer: 'visitorlink', audience: 'visitorlink-tenant' }
    );
    return { token, user: { id: person.id, name: person.name, role: person.role, phone: person.phone }, tenantId };
  }
}
