import { createClient, RedisClientType } from 'redis';
import { config } from '../config';
import { db } from './db';

export interface PassRecord { invitationId: number; personId: number; expireAt: number; type: number; token: string; }

export interface PassStore {
  set(key: string, rec: PassRecord, ttlSec: number): Promise<void>;
  get(key: string): Promise<PassRecord | null>;
  del(key: string): Promise<void>;
}

class RedisStore implements PassStore {
  private client: RedisClientType;
  constructor(client: RedisClientType) { this.client = client; }
  async set(key: string, rec: PassRecord, ttl: number) { await this.client.set(key, JSON.stringify(rec), { EX: ttl }); }
  async get(key: string) { const v = await this.client.get(key); return v ? JSON.parse(v) : null; }
  async del(key: string) { await this.client.del(key); }
}

class MysqlStore implements PassStore {
  async set(key: string, rec: PassRecord, ttl: number) {
    // key 形如 pass:{tenantId}:{token} 或 digital:{tenantId}:{digitalCode}
    const parts = key.split(':');
    const prefix = parts[0];
    const isDigital = prefix === 'digital';
    await db.execute(
      `INSERT INTO pass_token (tenant_id, token, digital_code, invitation_id, person_id, type, expire_at, status)
       VALUES (:tenantId, :token, :digitalCode, :invitationId, :personId, :type, FROM_UNIXTIME(:expireAt/1000), 1)
       ON DUPLICATE KEY UPDATE expire_at = FROM_UNIXTIME(:expireAt/1000), status = 1`,
      {
        token: isDigital ? `digital-${rec.token}` : rec.token,
        digitalCode: isDigital ? parts[2] : null,
        invitationId: rec.invitationId, personId: rec.personId, type: rec.type,
        expireAt: rec.expireAt,
      }
    );
  }
  async get(key: string): Promise<PassRecord | null> {
    const parts = key.split(':');
    const isDigital = parts[0] === 'digital';
    const value = parts[2];
    const rows: any[] = isDigital
      ? await db.query(`SELECT * FROM pass_token WHERE tenant_id = :tenantId AND digital_code = :code AND status = 1 AND expire_at > NOW() ORDER BY id DESC LIMIT 1`, { code: value })
      : await db.query(`SELECT * FROM pass_token WHERE tenant_id = :tenantId AND token = :token AND status = 1 AND expire_at > NOW() ORDER BY id DESC LIMIT 1`, { token: value });
    if (!rows.length) return null;
    const r = rows[0];
    return { invitationId: Number(r.invitation_id), personId: Number(r.person_id), expireAt: new Date(r.expire_at).getTime(), type: Number(r.type), token: r.token };
  }
  async del(key: string) {
    const parts = key.split(':');
    const isDigital = parts[0] === 'digital';
    if (isDigital) {
      await db.execute(`UPDATE pass_token SET status = 2 WHERE tenant_id = :tenantId AND digital_code = :code`, { code: parts[2] });
    } else {
      await db.execute(`UPDATE pass_token SET status = 2 WHERE tenant_id = :tenantId AND token = :token`, { token: parts[2] });
    }
  }
}

let instance: PassStore | null = null;
export async function getPassStore(): Promise<PassStore> {
  if (instance) return instance;
  if (config.redisEnabled) {
    const client = createClient({ url: config.redisUrl });
    client.on('error', (e) => console.error('[redis]', e.message));
    await client.connect();
    instance = new RedisStore(client as RedisClientType);
    console.log('[pass-store] Redis 模式已启用');
  } else {
    instance = new MysqlStore();
    console.log('[pass-store] MySQL 兜底模式已启用');
  }
  return instance;
}
