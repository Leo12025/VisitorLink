import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { config } from '../config';

export interface JwtPayload { tenantId: number; userId: number; role: number; channel?: string; platform?: boolean; }
export const Roles = (...roles: number[]) => SetMetadata('roles', roles);

@Injectable()
export class JwtGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) throw new UnauthorizedException('未登录');
    try {
      req.user = jwt.verify(token, config.jwtSecret) as JwtPayload;
      return true;
    } catch {
      throw new UnauthorizedException('登录态无效');
    }
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const roles: number[] = Reflect.getMetadata('roles', ctx.getHandler()) || [];
    if (!roles.length) return true;
    if (!req.user || !roles.includes(req.user.role)) throw new ForbiddenException('无权限');
    return true;
  }
}
