import { db } from './db';

export interface RuleResult {
  needApproval: boolean;
  isSpecial: boolean;
  reasons: string[];
  maxCount: number;
  maxDays: number;
}

/**
 * 规则引擎：读取租户规则，判断是否特殊申请及审批级别。
 * 命中条件：人数 > maxCount、时长 > maxDays、目标区域 secret_level >= 1。
 */
export async function evaluateRule(
  tenantId: number,
  input: { visitorCount?: number; start: Date; end: Date; areaId?: number | null; baseNeedApproval?: boolean }
): Promise<RuleResult> {
  const rows: any[] = await db.platformQuery(
    'SELECT * FROM rule WHERE tenant_id = ? AND scope = "tenant" AND enabled = 1', [tenantId]
  );
  const rule = rows[0] || {};
  const maxCount = rule.max_count ?? 10;
  const maxDays = rule.max_days ?? 7;
  const baseNeedApproval = input.baseNeedApproval === undefined ? (rule.need_approval ?? 1) : (input.baseNeedApproval ? 1 : 0);

  const reasons: string[] = [];
  const count = input.visitorCount ?? 1;
  if (count > maxCount) reasons.push(`来访人数 ${count} 超过上限 ${maxCount}`);
  const days = (input.end.getTime() - input.start.getTime()) / 86400000;
  if (days > maxDays) reasons.push(`时长 ${days.toFixed(1)} 天超过上限 ${maxDays}`);

  if (input.areaId) {
    const areas: any[] = await db.platformQuery(
      'SELECT secret_level FROM area WHERE tenant_id = ? AND id = ?', [tenantId, input.areaId]
    );
    if (areas.length && Number(areas[0].secret_level) >= 1) reasons.push('目标区域为特殊/涉密区域');
  }

  const isSpecial = reasons.length > 0;
  return { needApproval: !!(baseNeedApproval || isSpecial), isSpecial, reasons, maxCount, maxDays };
}
