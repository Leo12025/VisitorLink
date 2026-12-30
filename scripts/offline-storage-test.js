#!/usr/bin/env node
/** H5 离线存储回归：直接加载真实 offline-verify.ts，验证 IndexedDB 事务、迁移、隔离、容量与 localStorage 回退 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS: ' + name); }
  else { failed++; console.log('FAIL: ' + name + (detail ? ' | ' + detail : '')); }
}

function createLocalStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
  };
}

/** 最小 IndexedDB 内存实现：支持 objectStore、index、cursor、事务完成回调 */
function createIndexedDB() {
  const dbs = new Map();
  const keyRange = { only: (v) => ({ only: v }) };

  function matches(store, indexName, range) {
    const keyPath = indexName ? store.indexes.get(indexName) : null;
    const out = [];
    for (const [key, value] of store.rows.entries()) {
      const field = keyPath ? value[keyPath] : key;
      if (range && Object.prototype.hasOwnProperty.call(range, 'only')) {
        if (field !== range.only) continue;
      }
      out.push({ key, value });
    }
    return out;
  }

  function makeTx(db, names, mode) {
    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      _pending: 0,
      _done: false,
    };
    const request = (fn) => {
      tx._pending++;
      const req = { result: undefined, error: null, onsuccess: null, onerror: null };
      setTimeout(() => {
        try {
          req.result = fn();
          if (req.onsuccess) req.onsuccess({ target: req });
        } catch (e) {
          req.error = e;
          tx.error = e;
          if (req.onerror) req.onerror({ target: req });
        }
        tx._pending--;
        setTimeout(() => {
          if (tx._pending === 0 && !tx._done) {
            tx._done = true;
            if (tx.onerror && tx.error) tx.onerror({ target: tx });
            else if (tx.oncomplete) tx.oncomplete({ target: tx });
          }
        }, 0);
      }, 0);
      return req;
    };
    tx.objectStore = (name) => {
      const store = db.stores.get(name);
      if (!store) throw new Error('objectStore not found: ' + name);
      const clone = (v) => JSON.parse(JSON.stringify(v));
      const put = (value, allowUpdate) => {
        let key = store.keyPath ? value[store.keyPath] : undefined;
        if (key === undefined && store.autoIncrement) {
          key = ++store.auto;
          if (store.keyPath) value[store.keyPath] = key;
        }
        if (!allowUpdate && store.rows.has(key)) throw new Error('key exists');
        store.rows.set(key, clone(value));
        return key;
      };
      return {
        name,
        put: (value) => request(() => put(value, true)),
        add: (value) => request(() => put(value, false)),
        delete: (key) => request(() => { store.rows.delete(key); }),
        get: (key) => request(() => clone(store.rows.get(key))),
        index: (indexName) => ({
          getAll: (range) => request(() => matches(store, indexName, range).map((m) => clone(m.value))),
          getAllKeys: (range) => request(() => matches(store, indexName, range).map((m) => m.key)),
          openCursor: (range) => {
            const items = matches(store, indexName, range);
            let idx = 0;
            let deleted = false;
            const req = { result: null, error: null, onsuccess: null, onerror: null };
            const cursor = {
              get key() { return items[idx]?.key; },
              get value() { return items[idx] ? clone(items[idx].value) : undefined; },
              delete() { if (!deleted && items[idx]) { store.rows.delete(items[idx].key); deleted = true; } },
              continue() {
                idx++; deleted = false;
                req.result = idx < items.length ? cursor : null;
                if (req.onsuccess) req.onsuccess({ target: req });
              },
            };
            tx._pending++;
            setTimeout(() => {
              req.result = items.length ? cursor : null;
              if (req.onsuccess) req.onsuccess({ target: req });
              tx._pending--;
              setTimeout(() => {
                if (tx._pending === 0 && !tx._done) {
                  tx._done = true;
                  if (tx.oncomplete) tx.oncomplete({ target: tx });
                }
              }, 0);
            }, 0);
            return req;
          },
        }),
      };
    };
    return tx;
  }

  return {
    open(name, version) {
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      setTimeout(() => {
        let db = dbs.get(name);
        if (!db) {
          db = {
            name, version,
            objectStoreNames: { contains: (s) => db.stores.has(s) },
            stores: new Map(),
            createObjectStore(storeName, options = {}) {
              const store = {
                name: storeName, keyPath: options.keyPath || null,
                autoIncrement: !!options.autoIncrement, auto: 0,
                rows: new Map(), indexes: new Map(),
                createIndex(idxName, keyPath) { store.indexes.set(idxName, keyPath); },
              };
              db.stores.set(storeName, store);
              return store;
            },
            transaction(names, mode) { return makeTx(db, names, mode); },
          };
          dbs.set(name, db);
          req.result = db;
          if (req.onupgradeneeded) req.onupgradeneeded({ target: req });
        } else {
          req.result = db;
        }
        if (req.onsuccess) req.onsuccess({ target: req });
      }, 0);
      return req;
    },
    _keyRange: keyRange,
    _dbs: dbs,
  };
}

const source = fs.readFileSync(path.join(ROOT, 'packages/h5/src/utils/offline-verify.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadModule(sandbox) {
  const mod = { exports: {} };
  sandbox.module = mod;
  sandbox.exports = mod.exports;
  sandbox.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
  sandbox.btoa = (bin) => Buffer.from(bin, 'binary').toString('base64');
  sandbox.TextEncoder = TextEncoder;
  sandbox.TextDecoder = TextDecoder;
  sandbox.crypto = crypto.webcrypto;
  sandbox.console = console;
  sandbox.setTimeout = setTimeout;
  vm.runInNewContext(compiled, sandbox, { filename: 'offline-verify.js' });
  return mod.exports;
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function signedToken(nonce, iid = 901) {
  const now = Date.now();
  const st = new Date(now - 60000).toISOString();
  const et = new Date(now + 3600000).toISOString();
  const payload = {
    v: 1, tid: 1, iid, nonce, vn: '离线访客', vp: '13900000000', rs: '验收',
    st, et, aid: null, an: '', inv: '验收老师', minor: false, dc: '123456', exp: now + 3600000,
    code: 'VL-OFF', visitorName: '离线访客', visitorPhone: '13900000000', reason: '验收',
    startTime: st, endTime: et, areaId: null, areaName: '', inviterName: '验收老师', isMinor: false, source: 1,
  };
  const payloadStr = JSON.stringify(payload);
  const signature = crypto.createSign('SHA256').update(payloadStr).sign(privateKey, 'base64url');
  return { token: Buffer.from(payloadStr).toString('base64url') + '.' + signature, payload };
}

function makePkg(deviceId) {
  return {
    tenantId: 1, serverTime: Date.now(), publicKey, deviceId, deviceAreaId: null,
    windowMinutes: 60, areas: [], active: [], revokedNonces: [], blacklistedInvitationIds: [],
  };
}

async function main() {
  // ===== 场景 A：IndexedDB 主路径 =====
  const localStorage = createLocalStorage();
  const indexedDB = createIndexedDB();
  let persistCalled = false;
  const navigator = { storage: { persist: async () => { persistCalled = true; return true; } } };
  const mod = loadModule({ localStorage, indexedDB, IDBKeyRange: indexedDB._keyRange, navigator });

  await mod.initOfflineStorage();
  check('IndexedDB 初始化成功并申请持久化存储', mod.offlineStorageMode() === 'indexeddb' && persistCalled, mod.offlineStorageMode());

  const pkg = makePkg('DEV-A');
  await mod.savePackage('DEV-A', pkg);
  const loaded = await mod.loadPackage('DEV-A');
  check('离线包可写入并读取 IndexedDB', loaded?.deviceId === 'DEV-A' && loaded?.publicKey === publicKey && !!loaded?.syncedAt, JSON.stringify(loaded?.deviceId));
  check('不同设备离线包相互隔离', (await mod.loadPackage('DEV-B')) === null);

  const first = signedToken('nonce-idb-1');
  const r1 = await mod.verifyOffline(first.token, pkg, 1);
  const used1 = await mod.loadUsed('DEV-A');
  const queue1 = await mod.loadQueue('DEV-A');
  check('离线核验放行且一次性消费与补传日志原子提交', r1.pass === true && used1.includes('nonce-idb-1') && queue1.length === 1 && queue1[0].result === 'pass', JSON.stringify({ pass: r1.pass, used: used1.length, q: queue1.length }));
  const r1Again = await mod.verifyOffline(first.token, pkg, 1);
  check('同一离线码重复核验被 IndexedDB 已消费记录拦截', !r1Again.pass && r1Again.reason.includes('已核销'), r1Again.reason);

  const second = signedToken('nonce-idb-concurrent');
  const [c1, c2] = await Promise.all([mod.verifyOffline(second.token, pkg, 1), mod.verifyOffline(second.token, pkg, 1)]);
  const queueAfterConcurrent = await mod.loadQueue('DEV-A');
  check('并发重复核验仅放行一次', Number(c1.pass) + Number(c2.pass) === 1 && queueAfterConcurrent.length === 2, JSON.stringify({ c1: c1.pass, c2: c2.pass, q: queueAfterConcurrent.length }));

  await mod.queueLog('DEV-B', { nonce: 'deny-b', result: 'deny', reason: '测试', clientTime: Date.now(), method: 2 });
  await mod.clearQueue('DEV-A');
  check('clearQueue 仅清理目标设备补传队列', (await mod.loadQueue('DEV-A')).length === 0 && (await mod.loadQueue('DEV-B')).length === 1);

  for (let i = 0; i < 520; i++) {
    await mod.queueLog('DEV-B', { nonce: 'cap-' + i, result: 'deny', clientTime: Date.now(), method: 2 });
  }
  const cappedQueue = await mod.loadQueue('DEV-B');
  check('补传队列按设备限制在 500 条以内', cappedQueue.length <= 500 && cappedQueue.some((q) => q.nonce === 'cap-519'), String(cappedQueue.length));

  // ===== 场景 B：旧 localStorage 数据迁移 =====
  const legacyStorage = createLocalStorage();
  legacyStorage.setItem('vl_offline_pkg:OLD-1', JSON.stringify(makePkg('OLD-1')));
  legacyStorage.setItem('vl_offline_used:OLD-1', JSON.stringify(['old-used-1', 'old-used-2']));
  legacyStorage.setItem('vl_offline_queue:OLD-1', JSON.stringify([
    { nonce: 'old-used-1', result: 'pass', clientTime: Date.now(), method: 1 },
  ]));
  const legacyIndexedDB = createIndexedDB();
  const migrated = loadModule({ localStorage: legacyStorage, indexedDB: legacyIndexedDB, IDBKeyRange: legacyIndexedDB._keyRange, navigator: {} });
  await migrated.initOfflineStorage();
  check('旧 localStorage 离线包/已消费/队列迁移到 IndexedDB', (await migrated.loadPackage('OLD-1'))?.deviceId === 'OLD-1'
    && (await migrated.loadUsed('OLD-1')).length === 2
    && (await migrated.loadQueue('OLD-1')).length === 1
    && legacyStorage.getItem('vl_offline_pkg:OLD-1') === null
    && legacyStorage.getItem('vl_offline_used:OLD-1') === null
    && legacyStorage.getItem('vl_offline_queue:OLD-1') === null);

  // ===== 场景 C：无 IndexedDB 时回退 localStorage =====
  const fallbackStorage = createLocalStorage();
  const fallback = loadModule({ localStorage: fallbackStorage, indexedDB: undefined, navigator: {} });
  await fallback.initOfflineStorage();
  await fallback.savePackage('DEV-FB', makePkg('DEV-FB'));
  const fbToken = signedToken('nonce-fb-1');
  const fbPass = await fallback.verifyOffline(fbToken.token, await fallback.loadPackage('DEV-FB'), 3);
  check('不支持 IndexedDB 时自动回退 localStorage', fallback.offlineStorageMode() === 'localstorage'
    && fbPass.pass === true
    && (await fallback.loadUsed('DEV-FB')).includes('nonce-fb-1')
    && (await fallback.loadQueue('DEV-FB')).length === 1, fallback.offlineStorageMode());

  console.log(`\nH5 离线存储回归：${passed} 通过 / ${failed} 失败`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
