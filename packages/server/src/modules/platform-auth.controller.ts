import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import * as bcrypt from 'bcryptjs';
import { db } from '../common/db';
import { config } from '../config';

@Controller('api/v1/platform/auth')
export class PlatformAuthController {
  /** 平台管理员登录：独立账号体系，签发 platform:true 的 JWT */
  @Post('login')
  async login(@Body() body: any) {
    const rows: any[] = await db.platformQuery('SELECT * FROM sys_admin WHERE username = ? AND status = 1', [body.username]);
    if (!rows.length) throw new UnauthorizedException('账号或密码错误');
    const ok = await bcrypt.compare(body.password || '', rows[0].password_hash);
    if (!ok) throw new UnauthorizedException('账号或密码错误');
    const token = jwt.sign({ platform: true, adminId: rows[0].id, username: rows[0].username }, config.jwtSecret,
      { expiresIn: '8h', issuer: 'visitorlink', audience: 'visitorlink-platform' });
    return { token, username: rows[0].username };
  }
}
