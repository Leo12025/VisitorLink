import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { config } from '../config';

export interface JwtPayload {
  tenantId: number; userId: number; role: number; channel?: string; platform?: boolean;
}
export const Roles = (...roles: number[]) => SetMetadata('roles', roles);

function extractToken(req: any): string {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

/** 租户端 JWT：拒绝 platform token 调用租户接口 */
@Injectable()
export class JwtGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('未登录');
    try {
      const payload = jwt.verify(token, config.jwtSecret, { issuer: 'visitorlink', audience: 'visitorlink-tenant' }) as JwtPayload;
      if (payload.platform) throw new Error('平台账号不可访问租户接口');
      req.user = payload;
      return true;
    } catch (e: any) {
      if (e instanceof UnauthorizedException) throw e;
      throw new UnauthorizedException('登录态无效');
    }
  }
}

/** 平台端 JWT：仅允许 platform:true 的 token */
@Injectable()
export class PlatformGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('平台账号未登录');
    try {
      const payload = jwt.verify(token, config.jwtSecret, { issuer: 'visitorlink', audience: 'visitorlink-platform' }) as JwtPayload;
      if (!payload.platform) throw new Error('非平台账号');
      req.platformUser = payload;
      return true;
    } catch {
      throw new UnauthorizedException('平台登录态无效');
    }
  }
}

/** 角色守卫：同时读取类级与方法级 @Roles 元数据（方法级优先） */
@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const roles: number[] = Reflect.getMetadata('roles', ctx.getHandler())
      || Reflect.getMetadata('roles', ctx.getClass())
      || [];
    if (!roles.length) return true;
    if (!req.user || !roles.includes(req.user.role)) throw new ForbiddenException('无权限');
    return true;
  }
}
