import { Body, Controller, Post } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import * as bcrypt from 'bcryptjs';
import { db } from '../common/db';
import { config } from '../config';
import { getGateway } from '../channels/channel.gateway';
import { bizError } from '../common/response';
import { digitalCode } from '../common/crypto';
import { getSmsSettings, sendVisitorLoginCode } from '../common/sms.service';

@Controller('api/v1/auth')
export class AuthController {
  /** 访客验证码下发（频控 + 平台短信配置；未启用短信时 stub 返回演示码） */
  @Post('visitor-code')
  async visitorCode(@Body() body: any) {
    const tenant = await this.findTenant(body.tenantCode);
    const phone = String(body.phone || '').trim();
    if (!phone) bizError('请填写手机号');
    const sms = await getSmsSettings();
    const history: any[] = await db.platformQuery(
      'SELECT sent_at, send_count FROM visitor_code WHERE tenant_id = ? AND phone = ?', [tenant.id, phone],
    );
    if (history.length) {
      const elapsed = Date.now() - new Date(history[0].sent_at).getTime();
      if (elapsed < sms.cooldownSec * 1000) bizError(`发送过于频繁，请 ${sms.cooldownSec} 秒后重试`, 42900);
      const inWindow = elapsed < sms.windowMinutes * 60000;
      const nextCount = (inWindow ? Number(history[0].send_count || 0) : 0) + 1;
      if (nextCount > sms.maxPerWindow) bizError('验证码请求次数过多，请稍后再试', 42900);
    }
    const code = digitalCode();
    await db.platformExecute(
      `INSERT INTO visitor_code (tenant_id, phone, code, expire_at, sent_at, send_count)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE), NOW(), 1)
       ON DUPLICATE KEY UPDATE code = VALUES(code), expire_at = VALUES(expire_at), sent_at = NOW(),
         send_count = CASE WHEN TIMESTAMPDIFF(MINUTE, sent_at, NOW()) < ? THEN send_count + 1 ELSE 1 END`,
      [tenant.id, phone, code, sms.windowMinutes],
    );
    const sent = await sendVisitorLoginCode(phone, code);
    return { ok: true, expireMinutes: 5, mode: sent.mode, ...(sent.demoCode ? { demoCode: sent.demoCode } : {}) };
  }

  /** 访客手机号验证码登录：严格只签发 role=2 访客身份，不接触校内人员表 */
  @Post('visitor-login')
  async visitorLogin(@Body() body: any) {
    const tenant = await this.findTenant(body.tenantCode);
    const phone = String(body.phone || '').trim();
    const code = String(body.code || '').trim();
    if (!phone || !code) bizError('手机号与验证码必填');
    const rows: any[] = await db.platformQuery(
      'SELECT code FROM visitor_code WHERE tenant_id = ? AND phone = ? AND expire_at > NOW()',
      [tenant.id, phone],
    );
    if (!rows.length || rows[0].code !== code) bizError('验证码无效或已过期', 40100);
    await db.platformExecute('DELETE FROM visitor_code WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    return this.signVisitor(tenant.id, phone, body.name);
  }

  /**
   * 兼容旧版微信/演示登录：只允许访客（role=2）身份；
   * 校内教职工、管理员、门岗必须经 employee-login / admin-login 密码校验，杜绝免密冒充。
   */
  @Post('wx-login')
  async wxLogin(@Body() body: any) {
    const tenant = await this.findTenant(body.tenantCode);
    const phone = String(body.phone || '13800000001').trim();
    if (body.code) {
      const rows: any[] = await db.platformQuery(
        'SELECT code FROM visitor_code WHERE tenant_id = ? AND phone = ? AND expire_at > NOW()',
        [tenant.id, phone],
      );
      if (!rows.length || rows[0].code !== String(body.code)) bizError('验证码无效或已过期', 40100);
      await db.platformExecute('DELETE FROM visitor_code WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    }
    const person: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenant.id, phone]);
    if (person.length && Number(person[0].role) !== 2) {
      bizError('该手机号属于校内人员，请使用员工/管理员密码登录', 40300);
    }
    return this.signVisitor(tenant.id, phone, body.name);
  }

  private async signVisitor(tenantId: number, phone: string, name?: string) {
    let person: any[] = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenantId, phone]);
    if (!person.length) {
      await db.platformExecute('INSERT INTO person (tenant_id, name, phone, role, status) VALUES (?, ?, ?, 2, 1)', [tenantId, name || '访客', phone]);
      person = await db.platformQuery('SELECT * FROM person WHERE tenant_id = ? AND phone = ?', [tenantId, phone]);
    }
    return this.sign(tenantId, person[0]);
  }

  private async findTenant(tenantCode: any) {
    const tenants: any[] = await db.platformQuery('SELECT * FROM tenant WHERE code = ? AND status = 1', [tenantCode || 'shiyan']);
    if (!tenants.length) bizError('租户不存在或已停用');
    return tenants[0];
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
        [channel, body.corpId || body.corpid],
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
      [tenants[0].id, body.phone],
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
      [tenants[0].id, body.phone],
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
      { expiresIn: '12h', issuer: 'visitorlink', audience: 'visitorlink-tenant' },
    );
    return { token, user: { id: person.id, name: person.name, role: person.role, phone: person.phone }, tenantId };
  }
}
