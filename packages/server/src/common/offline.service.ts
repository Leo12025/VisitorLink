import * as crypto from 'crypto';
import { db } from './db';
import { config } from '../config';
import { encrypt, decrypt, digitalCode, randomSecret, hmacHex } from './crypto';
import { bizError } from './response';
import { dbTimeToMs } from './time';

const KEY_CONFIG = 'offline_signing_key';
const STATUS = { READY: 2, ACTIVE: 3 };

export interface OfflinePayload {
  v: number;
  tid: number;
  iid: number;
  nonce: string;
  code: string;
  vn: string;
  vp: string;
  rs: string;
  st: string;
  et: string;
  aid: number | null;
  an: string;
  inv: string;
  minor: boolean;
  source: number;
  dc: string;
  exp: number;
}

/** 平台级 RSA 签名密钥：私钥加密存储，公钥下发给门岗 H5 做本地验签 */
export async function getSigningKeys(): Promise<{ privateKey: string; publicKeyPem: string }> {
  if (process.env.OFFLINE_PRIVATE_KEY) {
    const privateKey = process.env.OFFLINE_PRIVATE_KEY;
    const pub = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();
    return { privateKey, publicKeyPem: pub };
  }
  const rows: any[] = await db.platformQuery('SELECT config_json FROM platform_config WHERE config_key = ?', [KEY_CONFIG]);
  if (rows[0]?.config_json?.privateKeyEnc) {
    return {
      privateKey: decrypt(rows[0].config_json.privateKeyEnc, config.jwtSecret),
      publicKeyPem: rows[0].config_json.publicKeyPem,
    };
  }
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const publicKeyPem = publicKey.toString();
  await db.platformExecute(
    'INSERT INTO platform_config (config_key, config_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)',
    [KEY_CONFIG, JSON.stringify({ privateKeyEnc: encrypt(privateKey.toString(), config.jwtSecret), publicKeyPem })],
  );
  return { privateKey: privateKey.toString(), publicKeyPem };
}

function signPayload(payload: OfflinePayload, privateKey: string): { token: string; signature: string; payloadStr: string } {
  const payloadStr = JSON.stringify(payload);
  const signature = crypto.createSign('SHA256').update(payloadStr).sign(privateKey, 'base64url');
  return { token: `${Buffer.from(payloadStr).toString('base64url')}.${signature}`, signature, payloadStr };
}

export function parseOfflineToken(token: string): { payload: OfflinePayload; payloadStr: string; signature: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  try {
    const payloadStr = Buffer.from(parts[0], 'base64url').toString('utf8');
    return { payload: JSON.parse(payloadStr), payloadStr, signature: parts[1] };
  } catch { return null; }
}

/** 签发一次性离线通行凭证（自包含签名 payload，断网可由门岗本地验签） */
export async function issueOfflineCredential(
  tenantId: number,
  invitationId: number,
  deviceId = '*',
  ttlMinutes = 60,
) {
  const invRows: any[] = await db.platformQuery('SELECT * FROM invitation WHERE tenant_id = ? AND id = ?', [tenantId, invitationId]);
  if (!invRows.length) bizError('邀约不存在', 40400);
  const inv = invRows[0];
  if (![STATUS.READY, STATUS.ACTIVE].includes(Number(inv.status))) bizError('邀约不可申请离线码', 40900);
  if (Number(inv.is_special) === 1) bizError('特殊申请需联网核验，不支持离线码', 40300);
  if (inv.area_id) {
    const areas: any[] = await db.platformQuery('SELECT secret_level FROM area WHERE tenant_id = ? AND id = ?', [tenantId, inv.area_id]);
    if (areas.length && Number(areas[0].secret_level) >= 1) bizError('涉密区域不支持离线码，请联网核验', 40300);
  }
  const phoneHash = hmacHex(config.jwtSecret, inv.visitor_phone || '');
  const black: any[] = await db.platformQuery('SELECT id FROM blacklist WHERE tenant_id = ? AND phone_hash = ?', [tenantId, phoneHash]);
  if (black.length) bizError('禁止通行', 40300);

  const now = Date.now();
  const end = dbTimeToMs(inv.end_time);
  const expireAt = Math.min(end, now + ttlMinutes * 60000);
  if (expireAt <= now) bizError('预约剩余时段不足，无法生成离线码', 40900);

  const areas: any[] = inv.area_id
    ? await db.platformQuery('SELECT name FROM area WHERE tenant_id = ? AND id = ?', [tenantId, inv.area_id])
    : [];
  const inviter: any[] = inv.inviter_id
    ? await db.platformQuery('SELECT name FROM person WHERE tenant_id = ? AND id = ?', [tenantId, inv.inviter_id])
    : [];
  const nonce = randomSecret(12);
  const dc = digitalCode();
  const payload: OfflinePayload = {
    v: 1, tid: Number(tenantId), iid: Number(inv.id), nonce,
    code: inv.code, vn: inv.visitor_name, vp: inv.visitor_phone, rs: inv.reason || '',
    st: String(inv.start_time), et: String(inv.end_time), aid: inv.area_id || null,
    an: areas[0]?.name || '未指定', inv: inviter[0]?.name || '自助登记',
    minor: !!inv.is_minor, source: Number(inv.source || 1), dc, exp: expireAt,
  };
  const { privateKey, publicKeyPem } = await getSigningKeys();
  const { token, signature, payloadStr } = signPayload(payload, privateKey);
  await db.platformExecute(
    `INSERT INTO offline_credential (tenant_id, device_id, nonce, invitation_id, digital_code, payload, signature, expire_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [tenantId, deviceId, nonce, payload.iid, dc, payloadStr, signature, new Date(expireAt)],
  );
  const appointment = {
    code: payload.code, visitorName: payload.vn, visitorPhone: payload.vp, reason: payload.rs,
    startTime: payload.st, endTime: payload.et, areaId: payload.aid, areaName: payload.an,
    inviterName: payload.inv, isMinor: payload.minor, source: payload.source,
  };
  return { token, digitalCode: dc, expireAt, oneTime: true, nonce, publicKey: publicKeyPem, appointment };
}

async function assertDevice(tenantId: number, deviceId: string) {
  const rows: any[] = await db.platformQuery(
    'SELECT id, name, area_id, status FROM device WHERE tenant_id = ? AND id = ? AND status = 1', [tenantId, deviceId],
  );
  if (!rows.length) bizError('核验设备未登记或已停用', 40400);
  return rows[0];
}

/** 门岗联网预同步：下发验签公钥、有效离线码索引、撤销列表与黑名单快照 */
export async function syncOfflinePackage(tenantId: number, deviceId: string) {
  const dev = await assertDevice(tenantId, deviceId);
  const { publicKeyPem } = await getSigningKeys();
  const rows: any[] = await db.platformQuery(
    `SELECT nonce, digital_code, payload, signature, expire_at FROM offline_credential
     WHERE tenant_id = ? AND status = 1 AND expire_at > NOW() AND device_id IN ('*', ?)
     ORDER BY expire_at ASC LIMIT 500`, [tenantId, deviceId],
  );
  const revoked: any[] = await db.platformQuery(
    'SELECT nonce FROM offline_credential WHERE tenant_id = ? AND status IN (2, 3) ORDER BY id DESC LIMIT 500', [tenantId],
  );
  const blackRows: any[] = await db.platformQuery('SELECT phone_hash FROM blacklist WHERE tenant_id = ? AND phone_hash IS NOT NULL', [tenantId]);
  const blackHashes = new Set(blackRows.map((b) => b.phone_hash));
  const areas: any[] = await db.platformQuery('SELECT id, parent_id, name, secret_level FROM area WHERE tenant_id = ?', [tenantId]);
  const blacklistedInvitationIds: number[] = [];
  const active = rows.map((r) => {
    const payload = parseOfflineToken(`${Buffer.from(r.payload).toString('base64url')}.${r.signature}`)?.payload;
    if (payload && blackHashes.has(hmacHex(config.jwtSecret, payload.vp || ''))) blacklistedInvitationIds.push(payload.iid);
    return {
      nonce: r.nonce,
      digitalCode: r.digital_code,
      token: `${Buffer.from(r.payload).toString('base64url')}.${r.signature}`,
      expireAt: new Date(r.expire_at).getTime(),
    };
  });
  return {
    tenantId: Number(tenantId),
    serverTime: Date.now(),
    publicKey: publicKeyPem,
    deviceId,
    deviceAreaId: dev.area_id,
    windowMinutes: 60,
    areas,
    active,
    revokedNonces: revoked.map((r) => r.nonce),
    blacklistedInvitationIds,
  };
}

/** 恢复联网后批量补传离线核验日志，核销一次性凭证并检测冲突 */
export async function uploadOfflineLogs(tenantId: number, deviceId: string, logs: any[]) {
  await assertDevice(tenantId, deviceId);
  let accepted = 0;
  const conflicts: Array<{ nonce: string; code: string; reason: string }> = [];
  for (const log of (logs || []).slice(0, 500)) {
    const nonce = String(log.nonce || '');
    const pass = log.result === 'pass';
    if (!nonce) { conflicts.push({ nonce, code: 'invalid', reason: '缺少凭证标识' }); continue; }
    const rows: any[] = await db.platformQuery(
      `SELECT * FROM offline_credential WHERE tenant_id = ? AND nonce = ? AND device_id IN ('*', ?)`,
      [tenantId, nonce, deviceId],
    );
    if (!rows.length) { conflicts.push({ nonce, code: 'unknown_credential', reason: '凭证不存在或非本租户签发' }); continue; }
    const cred = rows[0];
    if (Number(cred.status) === 3) {
      conflicts.push({ nonce, code: 'revoked', reason: '离线凭证已被撤销（签离/取消/黑名单）' });
      continue;
    }
    if (Number(cred.status) === 2 || cred.used_at) {
      conflicts.push({ nonce, code: 'already_used', reason: '离线凭证已核销（可能重复提交）' });
      continue;
    }
    const parsed = parseOfflineToken(`${Buffer.from(cred.payload).toString('base64url')}.${cred.signature}`);
    const invRows: any[] = await db.platformQuery('SELECT status FROM invitation WHERE tenant_id = ? AND id = ?', [tenantId, cred.invitation_id]);
    const invStatus = invRows[0] ? Number(invRows[0].status) : 0;
    const phoneHash = hmacHex(config.jwtSecret, parsed?.payload?.vp || '');
    const black: any[] = await db.platformQuery('SELECT id FROM blacklist WHERE tenant_id = ? AND phone_hash = ?', [tenantId, phoneHash]);
    const expired = Date.now() > new Date(cred.expire_at).getTime();
    const stillValid = [STATUS.READY, STATUS.ACTIVE].includes(invStatus) && !black.length && !expired;
    if (pass && !stillValid) {
      conflicts.push({ nonce, code: 'revoked', reason: expired ? '离线凭证已过期' : '补传时预约已失效或列入黑名单' });
      await db.platformExecute(
        'INSERT INTO access_log (tenant_id, person_id, invitation_id, device_id, direction, method, result, reason) VALUES (?, ?, ?, ?, 1, 3, 0, ?)',
        [tenantId, 0, cred.invitation_id, deviceId, '离线补传拦截：预约失效或黑名单'],
      );
      await db.platformExecute('UPDATE offline_credential SET status = 2, used_at = NOW() WHERE tenant_id = ? AND nonce = ?', [tenantId, nonce]);
      continue;
    }
    if (pass) {
      const upd = await db.platformExecute(
        'UPDATE offline_credential SET status = 2, used_at = NOW() WHERE tenant_id = ? AND nonce = ? AND status = 1',
        [tenantId, nonce],
      );
      if (!upd.affectedRows) { conflicts.push({ nonce, code: 'already_used', reason: '离线凭证并发核销' }); continue; }
      await db.platformExecute('UPDATE invitation SET status = ? WHERE tenant_id = ? AND id = ? AND status = ?', [STATUS.ACTIVE, tenantId, cred.invitation_id, STATUS.READY]);
    }
    await db.platformExecute(
      'INSERT INTO access_log (tenant_id, person_id, invitation_id, device_id, direction, method, result, reason) VALUES (?, ?, ?, ?, 1, 3, ?, ?)',
      [tenantId, 0, cred.invitation_id, deviceId, pass ? 1 : 0, pass ? '离线核验补传放行' : String(log.reason || '离线核验拒绝')],
    );
    accepted++;
  }
  return { accepted, conflicts };
}

/** 邀约取消/签离/加入黑名单时同步撤销未使用的离线凭证 */
export async function revokeOfflineCredentials(tenantId: number, opts: { invitationId?: number; phone?: string }) {
  if (opts.invitationId) {
    await db.platformExecute('UPDATE offline_credential SET status = 3 WHERE tenant_id = ? AND invitation_id = ? AND status = 1', [tenantId, opts.invitationId]);
  }
  if (opts.phone) {
    const invs: any[] = await db.platformQuery('SELECT id FROM invitation WHERE tenant_id = ? AND visitor_phone = ?', [tenantId, opts.phone]);
    const ids = invs.map((i) => Number(i.id));
    if (ids.length) {
      await db.platformExecute(`UPDATE offline_credential SET status = 3 WHERE tenant_id = ? AND status = 1 AND invitation_id IN (${ids.map(() => '?').join(',')})`, [tenantId, ...ids]);
    }
    const rows: any[] = await db.platformQuery('SELECT nonce, payload FROM offline_credential WHERE tenant_id = ? AND status = 1', [tenantId]);
    for (const r of rows) {
      try {
        const p: any = JSON.parse(r.payload);
        if (p.vp === opts.phone) {
          await db.platformExecute('UPDATE offline_credential SET status = 3 WHERE tenant_id = ? AND nonce = ?', [tenantId, r.nonce]);
        }
      } catch { /* ignore malformed payload */ }
    }
  }
}
