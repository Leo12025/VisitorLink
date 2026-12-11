import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as nodeCrypto from 'crypto';
import { db } from './db';
import { config } from '../config';
import { decrypt, hmacHex, sha256Hex } from './crypto';
import { audit } from './audit.service';

const TOLERANCE_MS = 5 * 60 * 1000;
const seenNonces = new Map<string, number>();

/** 开放接口独立鉴权：AppKey + HMAC-SHA256 签名 + 时间戳 + nonce 防重放 */
@Injectable()
export class OpenApiGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const appKey = String(req.headers['x-app-key'] || '');
    const timestamp = String(req.headers['x-timestamp'] || '');
    const nonce = String(req.headers['x-nonce'] || '');
    const signature = String(req.headers['x-signature'] || '');
    if (!appKey || !timestamp || !nonce || !signature) throw new UnauthorizedException('开放接口签名参数缺失');

    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > TOLERANCE_MS) throw new UnauthorizedException('开放接口时间戳已过期');

    const rows: any[] = await db.platformQuery('SELECT * FROM open_api_credential WHERE app_key = ? AND enabled = 1', [appKey]);
    if (!rows.length || !rows[0].app_secret_enc) throw new UnauthorizedException('开放接口密钥无效');
    const secret = decrypt(rows[0].app_secret_enc, config.jwtSecret);
    if (!secret) throw new UnauthorizedException('开放接口密钥无效');

    const path = String(req.originalUrl || req.url || '').split('?')[0];
    const bodyHash = sha256Hex(JSON.stringify(req.body || {}));
    const payload = `${req.method}\n${path}\n${timestamp}\n${nonce}\n${bodyHash}`;
    const expected = hmacHex(secret, payload);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !nodeCrypto.timingSafeEqual(a, b)) throw new UnauthorizedException('开放接口签名无效');

    const nonceKey = `${appKey}:${nonce}:${timestamp}`;
    const now = Date.now();
    for (const [key, at] of seenNonces) if (now - at > TOLERANCE_MS) seenNonces.delete(key);
    if (seenNonces.has(nonceKey)) throw new UnauthorizedException('开放接口请求重复');
    seenNonces.set(nonceKey, now);

    req.openTenantId = Number(rows[0].tenant_id);
    req.openAppKey = appKey;
    await db.platformExecute('UPDATE open_api_credential SET last_used_at = NOW() WHERE id = ?', [rows[0].id]);
    await audit(req.openTenantId, null, 'open_api.call', path, { appKey, method: req.method });
    return true;
  }
}
