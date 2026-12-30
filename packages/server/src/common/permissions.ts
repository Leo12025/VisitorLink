import { CanActivate, ExecutionContext, Injectable, SetMetadata, ForbiddenException } from '@nestjs/common';
import { db } from './db';

export const PERMISSION_CATALOG = [
  { code: 'invite.create', name: '发起邀约', description: '创建、撤销本人邀约并获取专属码' },
  { code: 'invite.proxy', name: '代发邀约', description: '代发邀约并查看全校邀约与看板' },
  { code: 'invite.approve', name: '审批邀约', description: '处理审批待办（不可审批本人发起的邀约）' },
  { code: 'pass.verify', name: '核验通行', description: '门岗扫码 / 6 位数字码核验与设备查看' },
  { code: 'log.query', name: '通行台账', description: '查看本校通行台账' },
  { code: 'person.manage', name: '人员与权限', description: '管理本校人员账号、角色与权限授权' },
  { code: 'tenant.config', name: '本校配置', description: '品牌、规则、码物料、渠道、黑名单、通知、开放接口与审计' },
] as const;

/** 角色默认权限：教职工=1、访客=2、租户管理员=3、门岗=4、监护人=5 */
export const ROLE_DEFAULT_PERMISSIONS: Record<number, string[]> = {
  1: ['invite.create'],
  2: [],
  3: PERMISSION_CATALOG.map((p) => p.code),
  4: ['invite.approve', 'pass.verify', 'log.query'],
  5: [],
};

const initializedTenants = new Set<number>();

/** 幂等初始化租户权限目录与角色默认授权，供新建租户与旧租户懒初始化共用 */
export async function ensureTenantPermissions(tenantId: number): Promise<void> {
  if (initializedTenants.has(tenantId)) return;
  for (const p of PERMISSION_CATALOG) {
    await db.platformExecute(
      'INSERT IGNORE INTO permission (code, name, description) VALUES (?, ?, ?)',
      [p.code, p.name, p.description],
    );
  }
  for (const [roleStr, codes] of Object.entries(ROLE_DEFAULT_PERMISSIONS)) {
    for (const code of codes) {
      await db.platformExecute(
        'INSERT IGNORE INTO permission_grant (tenant_id, target_type, target_id, permission_code, enabled) VALUES (?, 1, ?, ?, 1)',
        [tenantId, Number(roleStr), code],
      );
    }
  }
  initializedTenants.add(tenantId);
}

/** 计算生效权限：角色默认授权 + 人员单独授权（enabled=0 表示收回权限） */
export async function getEffectivePermissions(tenantId: number, role: number, userId: number): Promise<Set<string>> {
  await ensureTenantPermissions(tenantId);
  const rows: any[] = await db.platformQuery(
    `SELECT permission_code, enabled FROM permission_grant
     WHERE tenant_id = ? AND ((target_type = 1 AND target_id = ?) OR (target_type = 2 AND target_id = ?))`,
    [tenantId, role, userId],
  );
  const result = new Set<string>();
  for (const r of rows) {
    if (Number(r.enabled)) result.add(r.permission_code);
    else result.delete(r.permission_code);
  }
  return result;
}

export const RequirePermission = (...codes: string[]) => SetMetadata('permissions', codes);

/** 权限守卫：读取方法级/类级 @RequirePermission，按租户配置动态判定 */
@Injectable()
export class PermissionGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const codes: string[] = Reflect.getMetadata('permissions', ctx.getHandler())
      || Reflect.getMetadata('permissions', ctx.getClass())
      || [];
    if (!codes.length) return true;
    if (!req.user?.tenantId) throw new ForbiddenException('无权限');
    const effective = await getEffectivePermissions(Number(req.user.tenantId), Number(req.user.role), Number(req.user.userId || 0));
    if (codes.some((c) => effective.has(c))) return true;
    throw new ForbiddenException('无权限：需要 ' + codes.join(' / '));
  }
}
