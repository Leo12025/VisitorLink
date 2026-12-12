import mysql, { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { config } from '../config';
import { currentTenant } from './tenant';

export interface DbParams { [key: string]: any }

/**
 * 租户隔离数据访问层：
 * - 业务查询必须显式在 SQL 中写 `:tenantId` 占位符，且必须传对象参数
 * - 本层自动从 TenantContext 注入 tenantId，前端传参不可覆盖
 * - 平台级查询走 platformQuery，需显式标注，便于审计
 */
export class Db {
  private pool: Pool;
  constructor() {
    this.pool = mysql.createPool({
      host: config.db.host, port: config.db.port, user: config.db.user,
      password: config.db.password, database: config.db.database,
      waitForConnections: true, connectionLimit: 10, namedPlaceholders: true,
      charset: 'utf8mb4', timezone: '+08:00',
    });
  }

  private inject(sql: string, params: DbParams): DbParams {
    const ctx = currentTenant();
    if (!ctx || !ctx.tenantId) throw new Error('租户上下文缺失');
    if (!sql.includes(':tenantId')) throw new Error('租户查询必须包含 :tenantId 条件');
    return { ...params, tenantId: ctx.tenantId };
  }

  async query<T = RowDataPacket[]>(sql: string, params: DbParams = {}): Promise<T> {
    const [rows] = await this.pool.execute(sql, this.inject(sql, params));
    return rows as T;
  }

  async execute(sql: string, params: DbParams = {}): Promise<ResultSetHeader> {
    const [result] = await this.pool.execute(sql, this.inject(sql, params));
    return result as ResultSetHeader;
  }

  async platformQuery<T = RowDataPacket[]>(sql: string, params: DbParams = {}): Promise<T> {
    const [rows] = await this.pool.execute(sql, params);
    return rows as T;
  }

  async platformExecute(sql: string, params: DbParams = {}): Promise<ResultSetHeader> {
    const [result] = await this.pool.execute(sql, params);
    return result as ResultSetHeader;
  }
}

export const db = new Db();
