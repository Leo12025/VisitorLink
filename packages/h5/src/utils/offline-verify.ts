/** 门岗离线核验：RSA 公钥验签 + 快照/撤销/黑名单/一次性消费本地判定 + 补传队列 */

export interface OfflineAppointment {
  code: string;
  visitorName: string;
  visitorPhone: string;
  reason: string;
  startTime: string;
  endTime: string;
  areaId: number | null;
  areaName: string;
  inviterName: string;
  isMinor: boolean;
  source: number;
}

export interface OfflinePayload extends OfflineAppointment {
  v: number;
  tid: number;
  iid: number;
  nonce: string;
  vn: string;
  vp: string;
  rs: string;
  st: string;
  et: string;
  aid: number | null;
  an: string;
  inv: string;
  minor: boolean;
  dc: string;
  exp: number;
}

export interface OfflinePackage {
  tenantId: number;
  serverTime: number;
  publicKey: string;
  deviceId: string;
  deviceAreaId: number | null;
  windowMinutes: number;
  areas: Array<{ id: number; parent_id: number | null; name: string; secret_level: number }>;
  active: Array<{ nonce: string; digitalCode: string; token: string; expireAt: number }>;
  revokedNonces: string[];
  blacklistedInvitationIds: number[];
  syncedAt?: number;
}

export interface OfflineLog {
  nonce: string;
  result: 'pass' | 'deny';
  reason?: string;
  clientTime: number;
  method: number;
}

function pkgKey(deviceId: string) { return `vl_offline_pkg:${deviceId}`; }
function usedKey(deviceId: string) { return `vl_offline_used:${deviceId}`; }
function queueKey(deviceId: string) { return `vl_offline_queue:${deviceId}`; }

export function loadPackage(deviceId: string): OfflinePackage | null {
  try {
    const raw = localStorage.getItem(pkgKey(deviceId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
export function savePackage(deviceId: string, pkg: OfflinePackage) {
  localStorage.setItem(pkgKey(deviceId), JSON.stringify({ ...pkg, syncedAt: Date.now() }));
}
export function loadUsed(deviceId: string): string[] {
  try { return JSON.parse(localStorage.getItem(usedKey(deviceId)) || '[]'); } catch { return []; }
}
function markUsed(deviceId: string, nonce: string) {
  const used = Array.from(new Set([...loadUsed(deviceId), nonce])).slice(-1000);
  localStorage.setItem(usedKey(deviceId), JSON.stringify(used));
}
export function loadQueue(deviceId: string): OfflineLog[] {
  try { return JSON.parse(localStorage.getItem(queueKey(deviceId)) || '[]'); } catch { return []; }
}
export function clearQueue(deviceId: string) { localStorage.removeItem(queueKey(deviceId)); }
export function queueLog(deviceId: string, log: OfflineLog) {
  const q = [...loadQueue(deviceId), log].slice(-500);
  localStorage.setItem(queueKey(deviceId), JSON.stringify(q));
}

function base64UrlToBytes(input: string): Uint8Array {
  const pad = input.length % 4 ? '='.repeat(4 - (input.length % 4)) : '';
  const binary = atob(input.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return base64UrlToBytes(body.replace(/\+/g, '-').replace(/\//g, '_'));
}

export function decodeOfflineToken(token: string): { payload: OfflinePayload; payloadStr: string; signature: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  try {
    const payloadStr = new TextDecoder().decode(base64UrlToBytes(parts[0]));
    return { payload: JSON.parse(payloadStr), payloadStr, signature: parts[1] };
  } catch { return null; }
}

/** 扫码文本或 6 位数字码 → 离线凭证 token */
export function resolveOfflineToken(raw: string, pkg: OfflinePackage | null): string | null {
  const text = String(raw || '').trim();
  if (text.includes('.')) return decodeOfflineToken(text) ? text : null;
  if (/^\d{6}$/.test(text) && pkg) {
    return pkg.active.find((a) => a.digitalCode === text && a.expireAt > Date.now())?.token || null;
  }
  return null;
}

async function verifySignature(payloadStr: string, signature: string, publicKeyPem: string): Promise<boolean> {
  const cryptoApi = (globalThis as any).crypto;
  if (!cryptoApi?.subtle) return false;
  try {
    const key = await cryptoApi.subtle.importKey(
      'spki', pemToDer(publicKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
    );
    return await cryptoApi.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' }, key, base64UrlToBytes(signature), new TextEncoder().encode(payloadStr),
    );
  } catch { return false; }
}

function areaAllowed(areaId: number | null, deviceAreaId: number | null, areas: OfflinePackage['areas']): boolean {
  if (!areaId || !deviceAreaId) return true;
  if (areaId === deviceAreaId) return true;
  const byId = new Map(areas.map((a) => [Number(a.id), a]));
  let cur = byId.get(Number(deviceAreaId));
  let hops = 0;
  while (cur && hops++ < 10) {
    if (Number(cur.id) === Number(areaId)) return true;
    cur = cur.parent_id ? byId.get(Number(cur.parent_id)) : undefined;
  }
  return false;
}

export async function verifyOffline(raw: string, pkg: OfflinePackage | null, method: number) {
  if (!pkg) return { pass: false, reason: '尚未同步离线凭证包，请先联网同步', payload: null as OfflinePayload | null };
  const token = resolveOfflineToken(raw, pkg);
  const decoded = token ? decodeOfflineToken(token) : null;
  if (!decoded) return { pass: false, reason: '离线凭证格式无效（仅支持离线码二维码或 6 位离线数字码）', payload: null as OfflinePayload | null };
  const { payload, payloadStr, signature } = decoded;
  if (payload.tid !== pkg.tenantId) return { pass: false, reason: '离线凭证不属于当前租户', payload };
  if (!(await verifySignature(payloadStr, signature, pkg.publicKey))) {
    return { pass: false, reason: '离线凭证签名校验失败', payload };
  }
  const skew = (pkg.serverTime || Date.now()) - (pkg.syncedAt || Date.now());
  if (Date.now() + skew > Number(payload.exp) + 5000) return { pass: false, reason: '离线凭证已过期', payload };
  if (pkg.revokedNonces.includes(payload.nonce) || loadUsed(pkg.deviceId).includes(payload.nonce)) {
    return { pass: false, reason: '离线凭证已核销或已撤销', payload };
  }
  if (pkg.blacklistedInvitationIds.includes(payload.iid)) {
    return { pass: false, reason: '禁止通行（黑名单）', payload };
  }
  if (!areaAllowed(payload.aid, pkg.deviceAreaId, pkg.areas || [])) {
    return { pass: false, reason: '区域无权通行', payload };
  }
  const parseTime = (v: string) => {
    const s = String(v || '').trim();
    if (!s) return NaN;
    if (/[+-]\d{2}:?\d{2}$/.test(s) || /GMT|Z$/i.test(s)) return new Date(s).getTime();
    return new Date(s.replace(' ', 'T') + '+08:00').getTime();
  };
  const start = parseTime(payload.st);
  const end = parseTime(payload.et);
  if (Date.now() + skew < start || Date.now() + skew > end) {
    return { pass: false, reason: '不在预约时段', payload };
  }
  markUsed(pkg.deviceId, payload.nonce);
  queueLog(pkg.deviceId, { nonce: payload.nonce, result: 'pass', clientTime: Date.now(), method });
  return { pass: true, reason: '', payload };
}
