import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { config } from '../config';
import { runWithTenant } from './tenant';

/** 请求入口解析 tenantId：JWT claim → scene 参数 → 请求体 tenantCode（仅登录接口） */
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(req: any, res: any, next: () => void) {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    let tenantId: number | undefined;
    let payload: any = null;

    if (token) {
      try {
        payload = jwt.verify(token, config.jwtSecret) as any;
        tenantId = payload.tenantId;
      } catch { /* 由 JwtGuard 处理 */ }
    }

    if (!tenantId && req.query.scene) {
      const m = String(req.query.scene).match(/ tenantId=(\d+)/) || String(req.query.scene).match(/tenantId=(\d+)/);
      if (m) tenantId = Number(m[1]);
    }
    if (!tenantId && req.body?.tenantCode) {
      // 仅限登录接口使用，后续由具体接口验证
      tenantId = -1; // 占位，登录接口内部按 code 查询
    }

    if (!tenantId) {
      // 平台级接口允许无租户上下文
      if (req.path.startsWith('/api/v1/platform/')) return next();
      // 其他接口需要上下文；为了在 guard/controller 中给明确错误，这里放行但不设置
      return next();
    }

    req.user = payload;
    // run 的回调执行 next()，AsyncLocalStorage 在同步调用中保持上下文
    runWithTenant<any>({ tenantId, userId: payload?.userId, role: payload?.role, channel: payload?.channel }, () => {
      next();
      return null as any;
    });
  }
}
