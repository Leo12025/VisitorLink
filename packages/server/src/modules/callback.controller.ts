import { Body, Controller, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { db } from '../common/db';
import { bizError } from '../common/response';
import { advanceApproval, rejectApproval } from '../common/approval-flow';

/**
 * 渠道审批回调：独立免 JWT 入口，使用渠道 callback_secret 做 HMAC 验签。
 * 签名规则：HMAC_SHA256(secret, `${timestamp}.${rawBody}`)，Header:
 *   x-vl-timestamp: Unix 毫秒
 *   x-vl-signature: hex 签名
 * 5 分钟以外的请求视为重放拒绝。
 */
@Controller('api/v1/callback')
export class CallbackController {
  @Post('approval/:type')
  async approval(
    @Param('type') type: string,
    @Headers('x-vl-timestamp') ts: string,
    @Headers('x-vl-signature') signature: string,
    @Body() body: any
  ) {
    if (!ts || !signature) throw new UnauthorizedException('缺少签名头');
    if (Math.abs(Date.now() - Number(ts)) > 5 * 60 * 1000) bizError('回调已过期（防重放）', 40300);

    const ext = body.externalId || body.instanceId;
    if (!ext) bizError('缺少审批实例 ID');

    // 由 external_id 与渠道类型反查租户与渠道凭据，不信任请求体 tenantId
    const credRows: any[] = await db.platformQuery(
      `SELECT c.tenant_id, c.callback_secret, c.channel_type
       FROM approval a JOIN channel_credential c ON c.tenant_id = a.tenant_id AND c.channel_type = a.channel_type
       WHERE a.external_id = ? AND a.channel_type = ? AND c.enabled = 1`,
      [ext, type]
    );
    if (!credRows.length || !credRows[0].callback_secret) bizError('未找到对应的渠道回调配置', 40400);

    const crypto = require('crypto');
    const expected = crypto.createHmac('sha256', credRows[0].callback_secret)
      .update(`${ts}.${JSON.stringify(body)}`).digest('hex');
    if (expected !== signature) throw new UnauthorizedException('回调签名无效');

    const rows: any[] = await db.platformQuery(
      'SELECT * FROM approval WHERE tenant_id = ? AND channel_type = ? AND external_id = ? AND result = 0',
      [credRows[0].tenant_id, type, ext]
    );
    if (!rows.length) return { ok: true, ignored: true }; // 幂等：已处理直接返回

    const pass = body.result === 'agree' || body.result === 1;
    // 条件更新保证并发幂等
    const upd = await db.platformExecute(
      'UPDATE approval SET result = ? WHERE id = ? AND result = 0',
      [pass ? 1 : 2, rows[0].id]
    );
    if (!upd.affectedRows) return { ok: true, ignored: true };
    if (pass) await advanceApproval(credRows[0].tenant_id, rows[0].invitation_id);
    else await rejectApproval(credRows[0].tenant_id, rows[0].invitation_id);
    return { ok: true };
  }
}
