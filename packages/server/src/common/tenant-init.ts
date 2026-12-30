import * as bcrypt from 'bcryptjs';
import { db } from './db';
import { bizError } from './response';
import { ensureTenantPermissions } from './permissions';

export interface TenantAdminInput {
  name: string;
  phone: string;
  password: string;
}

/** 幂等初始化新租户的默认规则、入口码、核验设备与权限配置 */
export async function initializeTenantBasics(tenantId: number, admin?: TenantAdminInput): Promise<number | null> {
  await ensureTenantPermissions(tenantId);
  await db.platformExecute(
    'INSERT IGNORE INTO rule (tenant_id, scope, need_approval, self_register_enabled, self_register_need_approval) VALUES (?, "tenant", 1, 1, 1)',
    [tenantId],
  );
  await db.platformExecute(
    'INSERT IGNORE INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (?, 1, "default", "教职工邀约入口", UUID())',
    [tenantId],
  );
  await db.platformExecute(
    'INSERT IGNORE INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret) VALUES (?, 2, "gate", "校门登记", UUID())',
    [tenantId],
  );
  await db.platformExecute(
    'INSERT IGNORE INTO device (id, tenant_id, name, area_id, type, status) VALUES (?, ?, ?, NULL, 4, 1)',
    [`WEB-VERIFY-${tenantId}`, tenantId, `网页核验终端-${tenantId}`],
  );
  await db.platformExecute(
    'INSERT IGNORE INTO device (id, tenant_id, name, area_id, type, status) VALUES (?, ?, ?, NULL, 4, 1)',
    [`MINI-GATE-${tenantId}`, tenantId, `小程序核验端-${tenantId}`],
  );
  if (admin) return createTenantAdmin(tenantId, admin);
  return null;
}

export async function createTenantAdmin(tenantId: number, admin: TenantAdminInput): Promise<number> {
  const name = String(admin?.name || '').trim();
  const phone = String(admin?.phone || '').trim();
  const password = String(admin?.password || '');
  if (!name || !phone) bizError('租户管理员姓名与手机号必填');
  if (password.length < 6) bizError('密码至少 6 位', 40001);
  const exists: any[] = await db.platformQuery('SELECT id FROM person WHERE tenant_id = ? AND phone = ?', [tenantId, phone]);
  if (exists.length) bizError('该手机号已在本校人员中存在', 40900);
  const hash = await bcrypt.hash(password, 10);
  const r = await db.platformExecute(
    'INSERT INTO person (tenant_id, name, phone, password_hash, role, status) VALUES (?, ?, ?, ?, 3, 1)',
    [tenantId, name, phone, hash],
  );
  return Number(r.insertId);
}
