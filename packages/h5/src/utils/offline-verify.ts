/** 门岗离线核验：RSA 公钥验签 + 快照/撤销/黑名单/一次性消费本地判定 + 补传队列
 *  离线包、已消费 nonce 与补传队列存放在 IndexedDB（事务提交、按设备隔离、支持大容量快照），
 *  浏览器不支持 IndexedDB 时自动回退 localStorage。
 */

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

const DB_NAME = 'visitorlink-offline';
const DB_VERSION = 1;
const STORE_PACKAGES = 'packages';
const STORE_USED = 'used';
const STORE_QUEUE = 'queue';
const MAX_USED = 1000;
const MAX_QUEUE = 500;

function pkgKey(deviceId: string) { return `vl_offline_pkg:${deviceId}`; }
function usedKey(deviceId: string) { return `vl_offline_used:${deviceId}`; }
function queueKey(deviceId: string) { return `vl_offline_queue:${deviceId}`; }

let dbPromise: Promise<IDBDatabase | null> | null = null;
let storageMode: 'indexeddb' | 'localstorage' = 'localstorage';

/** 当前门岗终端使用的本地存储引擎，便于界面与诊断查看 */
export function offlineStorageMode() { return storageMode; }

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKAGES)) {
          db.createObjectStore(STORE_PACKAGES, { keyPath: 'deviceId' });
        }
        if (!db.objectStoreNames.contains(STORE_USED)) {
          const store = db.createObjectStore(STORE_USED, { keyPath: 'key' });
          store.createIndex('byDevice', 'deviceId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const store = db.createObjectStore(STORE_QUEUE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('byDevice', 'deviceId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  }).then((db) => {
    storageMode = db ? 'indexeddb' : 'localstorage';
    return db;
  });
  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function clearByDevice(db: IDBDatabase, storeName: string, deviceId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.index('byDevice').openCursor(IDBKeyRange.only(deviceId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function trimByDevice(db: IDBDatabase, storeName: string, deviceId: string, limit: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.index('byDevice').getAllKeys(IDBKeyRange.only(deviceId));
    req.onsuccess = () => {
      const keys = (req.result || []) as IDBValidKey[];
      for (const key of keys.slice(0, Math.max(0, keys.length - limit))) store.delete(key);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function legacyDeviceIds(): string[] {
  const ids = new Set<string>();
  const prefixes = [pkgKey(''), usedKey(''), queueKey('')];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    for (const p of prefixes) {
      if (key.startsWith(p) && key.length > p.length) ids.add(key.slice(p.length));
    }
  }
  return Array.from(ids);
}

function readLegacyJson<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
  catch { return null; }
}

/** 启动门岗终端时调用：申请持久化存储，并将旧版 localStorage 离线数据一次性迁移到 IndexedDB */
export async function initOfflineStorage(): Promise<void> {
  const db = await openDb();
  try { await (navigator as any)?.storage?.persist?.(); } catch {}
  if (!db) return;
  for (const deviceId of legacyDeviceIds()) {
    try {
      const pkg = readLegacyJson<OfflinePackage>(pkgKey(deviceId));
      if (pkg) {
        await idbRequest(db.transaction(STORE_PACKAGES, 'readwrite')
          .objectStore(STORE_PACKAGES).put({ deviceId, pkg }));
        localStorage.removeItem(pkgKey(deviceId));
      }
      const used = readLegacyJson<string[]>(usedKey(deviceId));
      if (Array.isArray(used) && used.length) {
        const tx = db.transaction(STORE_USED, 'readwrite');
        const store = tx.objectStore(STORE_USED);
        for (const nonce of used.slice(-MAX_USED)) {
          store.put({ key: `${deviceId}:${nonce}`, deviceId, nonce, at: Date.now() });
        }
        await txDone(tx);
        localStorage.removeItem(usedKey(deviceId));
      }
      const queue = readLegacyJson<OfflineLog[]>(queueKey(deviceId));
      if (Array.isArray(queue) && queue.length) {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORE_QUEUE);
        for (const log of queue.slice(-MAX_QUEUE)) store.add({ deviceId, log });
        await txDone(tx);
        localStorage.removeItem(queueKey(deviceId));
      }
    } catch {}
  }
}

export async function loadPackage(deviceId: string): Promise<OfflinePackage | null> {
  const db = await openDb();
  if (!db) return readLegacyJson<OfflinePackage>(pkgKey(deviceId));
  try {
    const rec = await idbRequest<any>(db.transaction(STORE_PACKAGES, 'readonly').objectStore(STORE_PACKAGES).get(deviceId));
    return rec?.pkg || readLegacyJson<OfflinePackage>(pkgKey(deviceId));
  } catch { return readLegacyJson<OfflinePackage>(pkgKey(deviceId)); }
}

export async function savePackage(deviceId: string, pkg: OfflinePackage): Promise<void> {
  const value = { ...pkg, syncedAt: Date.now() };
  const db = await openDb();
  if (!db) { localStorage.setItem(pkgKey(deviceId), JSON.stringify(value)); return; }
  await idbRequest(db.transaction(STORE_PACKAGES, 'readwrite').objectStore(STORE_PACKAGES).put({ deviceId, pkg: value }));
}

export async function loadUsed(deviceId: string): Promise<string[]> {
  const db = await openDb();
  if (!db) return readLegacyJson<string[]>(usedKey(deviceId)) || [];
  try {
    const rows = await idbRequest<any[]>(db.transaction(STORE_USED, 'readonly')
      .objectStore(STORE_USED).index('byDevice').getAll(IDBKeyRange.only(deviceId)));
    return (rows || []).sort((a, b) => Number(a.at) - Number(b.at)).map((r) => r.nonce).slice(-MAX_USED);
  } catch { return readLegacyJson<string[]>(usedKey(deviceId)) || []; }
}

export async function loadQueue(deviceId: string): Promise<OfflineLog[]> {
  const db = await openDb();
  if (!db) return readLegacyJson<OfflineLog[]>(queueKey(deviceId)) || [];
  try {
    const rows = await idbRequest<any[]>(db.transaction(STORE_QUEUE, 'readonly')
      .objectStore(STORE_QUEUE).index('byDevice').getAll(IDBKeyRange.only(deviceId)));
    return (rows || []).sort((a, b) => Number(a.id) - Number(b.id)).map((r) => r.log).slice(-MAX_QUEUE);
  } catch { return readLegacyJson<OfflineLog[]>(queueKey(deviceId)) || []; }
}

export async function clearQueue(deviceId: string): Promise<void> {
  const db = await openDb();
  if (!db) { localStorage.removeItem(queueKey(deviceId)); return; }
  await clearByDevice(db, STORE_QUEUE, deviceId);
}

export async function queueLog(deviceId: string, log: OfflineLog): Promise<void> {
  const db = await openDb();
  if (!db) {
    const q = [...(readLegacyJson<OfflineLog[]>(queueKey(deviceId)) || []), log].slice(-MAX_QUEUE);
    localStorage.setItem(queueKey(deviceId), JSON.stringify(q));
    return;
  }
  const tx = db.transaction(STORE_QUEUE, 'readwrite');
  tx.objectStore(STORE_QUEUE).add({ deviceId, log });
  await txDone(tx);
  await trimByDevice(db, STORE_QUEUE, deviceId, MAX_QUEUE);
}

/** 一次性消费标记与补传日志在同一事务中提交，避免终端断电/崩溃导致重复放行或丢单 */
async function commitPass(deviceId: string, nonce: string, log: OfflineLog): Promise<void> {
  const db = await openDb();
  if (!db) {
    const used = Array.from(new Set([...(readLegacyJson<string[]>(usedKey(deviceId)) || []), nonce])).slice(-MAX_USED);
    localStorage.setItem(usedKey(deviceId), JSON.stringify(used));
    const q = [...(readLegacyJson<OfflineLog[]>(queueKey(deviceId)) || []), log].slice(-MAX_QUEUE);
    localStorage.setItem(queueKey(deviceId), JSON.stringify(q));
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_USED, STORE_QUEUE], 'readwrite');
    tx.objectStore(STORE_USED).put({ key: `${deviceId}:${nonce}`, deviceId, nonce, at: Date.now() });
    tx.objectStore(STORE_QUEUE).add({ deviceId, log });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  await trimByDevice(db, STORE_USED, deviceId, MAX_USED);
  await trimByDevice(db, STORE_QUEUE, deviceId, MAX_QUEUE);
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

const inFlight = new Set<string>();

export async function verifyOffline(raw: string, pkg: OfflinePackage | null, method: number) {
  if (!pkg) return { pass: false, reason: '尚未同步离线凭证包，请先联网同步', payload: null as OfflinePayload | null };
  const token = resolveOfflineToken(raw, pkg);
  const decoded = token ? decodeOfflineToken(token) : null;
  if (!decoded) return { pass: false, reason: '离线凭证格式无效（仅支持离线码二维码或 6 位离线数字码）', payload: null as OfflinePayload | null };
  const { payload, payloadStr, signature } = decoded;
  const lockKey = `${pkg.deviceId}:${payload.nonce}`;
  if (inFlight.has(lockKey)) {
    return { pass: false, reason: '离线凭证核验中，请勿重复提交', payload };
  }
  inFlight.add(lockKey);
  try {
    if (payload.tid !== pkg.tenantId) return { pass: false, reason: '离线凭证不属于当前租户', payload };
    if (!(await verifySignature(payloadStr, signature, pkg.publicKey))) {
      return { pass: false, reason: '离线凭证签名校验失败', payload };
    }
    const skew = (pkg.serverTime || Date.now()) - (pkg.syncedAt || Date.now());
    if (Date.now() + skew > Number(payload.exp) + 5000) return { pass: false, reason: '离线凭证已过期', payload };
    if (pkg.revokedNonces.includes(payload.nonce) || (await loadUsed(pkg.deviceId)).includes(payload.nonce)) {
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
    await commitPass(pkg.deviceId, payload.nonce, { nonce: payload.nonce, result: 'pass', clientTime: Date.now(), method });
    return { pass: true, reason: '', payload };
  } finally {
    inFlight.delete(lockKey);
  }
}
