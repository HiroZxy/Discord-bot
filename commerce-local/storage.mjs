// Persistance SQLite locale + chiffrement AES-256-GCM des secrets.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createCipheriv, createDecipheriv, randomUUID } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from './calculations.mjs';
import { DEFAULT_PAYMENT_RATES } from './payments.mjs';
import { LIVE_SHOPS, SHOP_GRIDS, SHOP_UNITS, AGENT_PAYMENT_MODE } from './catalogue-pricing.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA_DIR = process.env.COMMERCE_DATA_DIR || join(HERE, 'data');

const SCHEMA = `
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS credentials(shop TEXT, provider TEXT, payload TEXT NOT NULL, PRIMARY KEY(shop,provider));
CREATE TABLE IF NOT EXISTS orders(shop TEXT, id TEXT, json TEXT NOT NULL, PRIMARY KEY(shop,id));
CREATE TABLE IF NOT EXISTS ads(shop TEXT, date TEXT, json TEXT NOT NULL, PRIMARY KEY(shop,date));
CREATE TABLE IF NOT EXISTS meta_cache(cache_key TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_status(shop TEXT, provider TEXT, json TEXT NOT NULL, PRIMARY KEY(shop,provider));
CREATE TABLE IF NOT EXISTS budget_observations(shop TEXT, date TEXT, json TEXT NOT NULL, PRIMARY KEY(shop,date));
CREATE TABLE IF NOT EXISTS cash_movements(id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shopify_payouts(shop TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(key TEXT PRIMARY KEY, status TEXT NOT NULL, leaseAt INTEGER, retryAt INTEGER, lastAt INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS meta_account_ads(shop TEXT, account TEXT, date TEXT, json TEXT NOT NULL, PRIMARY KEY(shop,account,date));
CREATE TABLE IF NOT EXISTS meta_migrations(shop TEXT PRIMARY KEY);
`;

export function initialState() {
  const shops = LIVE_SHOPS.map(s => ({
    id: s.id, name: s.name, domain: s.domain, launchDate: s.launchDate, paymentRate: 1.5,
    paymentRates: structuredClone(DEFAULT_PAYMENT_RATES), excludedTags: [], ignoredProductTitles: [],
    unitsByTitle: { ...(SHOP_UNITS[s.id] || {}) },
    grids: (SHOP_GRIDS[s.id] || []).map(g => ({ ...g, prices: [...g.prices] }))
  }));
  return {
    mode: 'live', shops, expenses: [], receipts: [], subs: [],
    settings: { ...DEFAULT_SETTINGS, agentPaymentMode: AGENT_PAYMENT_MODE, cashTrackingStart: null, subscriptionSeedVersion: 1, payoutReceiptDates: {}, metaCash: {}, payoutClosedDates: [] }
  };
}

export function openStore(dataDir = DEFAULT_DATA_DIR) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try { chmodSync(dataDir, 0o700); } catch {}
  const keyFile = join(dataDir, '.secret-key');
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  const key = readFileSync(keyFile);
  if (key.length !== 32) throw new Error('Clé de chiffrement locale invalide.');
  const dbFile = join(dataDir, 'commerce.sqlite');
  const fresh = !existsSync(dbFile);
  const db = new DatabaseSync(dbFile);
  try { chmodSync(dbFile, 0o600); } catch {}
  db.exec(SCHEMA);
  const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } };

  const encrypt = obj => {
    const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), ct].map(b => b.toString('base64')).join('.');
  };
  const decrypt = payload => {
    const [iv, tag, ct] = payload.split('.').map(x => Buffer.from(x, 'base64'));
    const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(ct), d.final()]).toString('utf8'));
  };
  const row = (sql, ...a) => db.prepare(sql).get(...a);
  const rows = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const parse = r => (r ? JSON.parse(r.json) : null);

  // Migration initiale atomique.
  tx(() => {
    if (!row('SELECT id FROM state WHERE id=1')) run('INSERT INTO state(id,json) VALUES(1,?)', JSON.stringify(initialState()));
    const st = parse(row('SELECT json FROM state WHERE id=1'));
    let changed = false;
    st.settings = { ...DEFAULT_SETTINGS, ...st.settings };
    if ('chargeRate' in st.settings) { delete st.settings.chargeRate; changed = true; }
    if (changed) run('UPDATE state SET json=? WHERE id=1', JSON.stringify(st));
    // Ancienne table ads (compte unique) → meta_account_ads, une seule fois par shop.
    for (const { shop } of rows('SELECT DISTINCT shop FROM ads')) {
      if (row('SELECT shop FROM meta_migrations WHERE shop=?', shop)) continue;
      const legacy = row('SELECT payload FROM credentials WHERE shop=? AND provider=?', shop, 'meta');
      let account = 'legacy'; try { if (legacy) account = String(decrypt(legacy.payload).accountId).replace(/^act_/, ''); } catch {}
      for (const r of rows('SELECT date,json FROM ads WHERE shop=?', shop)) {
        const j = JSON.parse(r.json);
        run('INSERT OR IGNORE INTO meta_account_ads(shop,account,date,json) VALUES(?,?,?,?)', shop, account, r.date, JSON.stringify({ shopId: shop, accountId: account, date: r.date, spend: j.spend }));
      }
      run('INSERT INTO meta_migrations(shop) VALUES(?)', shop);
    }
  });

  const store = {
    db, dataDir, fresh, tx,
    getState() { return parse(row('SELECT json FROM state WHERE id=1')); },
    putState(state) { run('UPDATE state SET json=? WHERE id=1', JSON.stringify(state)); },
    // Credentials
    setCredential(shop, provider, payload) { run('INSERT INTO credentials(shop,provider,payload) VALUES(?,?,?) ON CONFLICT(shop,provider) DO UPDATE SET payload=excluded.payload', shop, provider, encrypt(payload)); },
    getCredential(shop, provider) { const r = row('SELECT payload FROM credentials WHERE shop=? AND provider=?', shop, provider); return r ? decrypt(r.payload) : null; },
    deleteCredential(shop, provider) { run('DELETE FROM credentials WHERE shop=? AND provider=?', shop, provider); },
    listCredentialKeys() { return rows('SELECT shop,provider FROM credentials'); },
    metaAccounts(shop) {
      const out = new Map();
      for (const r of rows("SELECT provider,payload FROM credentials WHERE shop=? AND (provider='meta' OR provider LIKE 'meta:%')", shop)) {
        try { const c = decrypt(r.payload); const id = String(c.accountId).replace(/^act_/, ''); if (!out.has(id) || r.provider !== 'meta') out.set(id, { ...c, accountId: id, provider: r.provider }); } catch {}
      }
      return [...out.values()];
    },
    // Orders
    upsertOrders(shop, orders) {
      tx(() => {
        for (const o of orders) {
          const prev = parse(row('SELECT json FROM orders WHERE shop=? AND id=?', shop, o.id));
          if (prev && Number.isFinite(prev.realFees) && !Number.isFinite(o.realFees) && Math.abs(prev.gross - o.gross) <= 0.001) { o.realFees = prev.realFees; o.realFeeSource = prev.realFeeSource; if (prev.balanceFeeIds) o.balanceFeeIds = prev.balanceFeeIds; }
          if (prev && prev.realFeeSource === 'balance_transactions' && o.realFeeSource === 'order_transactions' && Math.abs(prev.gross - o.gross) <= 0.001) { o.realFees = prev.realFees; o.realFeeSource = prev.realFeeSource; o.balanceFeeIds = prev.balanceFeeIds; }
          run('INSERT INTO orders(shop,id,json) VALUES(?,?,?) ON CONFLICT(shop,id) DO UPDATE SET json=excluded.json', shop, o.id, JSON.stringify(o));
        }
      });
    },
    getOrders() { return rows('SELECT json FROM orders').map(parse); },
    // Meta spend par compte
    replaceMetaRange(shop, account, start, end, dayRows) {
      tx(() => {
        if (!row('SELECT shop FROM meta_migrations WHERE shop=?', shop)) run('INSERT INTO meta_migrations(shop) VALUES(?)', shop);
        run('DELETE FROM meta_account_ads WHERE shop=? AND account=? AND date>=? AND date<=?', shop, account, start, end);
        for (const d of dayRows) run('INSERT INTO meta_account_ads(shop,account,date,json) VALUES(?,?,?,?)', shop, account, d.date, JSON.stringify({ shopId: shop, accountId: account, date: d.date, spend: d.spend }));
      });
    },
    getAds() {
      const migrated = new Set(rows('SELECT shop FROM meta_migrations').map(r => r.shop));
      const legacy = rows('SELECT shop,date,json FROM ads').filter(r => !migrated.has(r.shop)).map(r => ({ shopId: r.shop, accountId: 'legacy', date: r.date, spend: JSON.parse(r.json).spend }));
      return [...rows('SELECT json FROM meta_account_ads').map(parse), ...legacy];
    },
    // Cache
    cacheGet(k) { return parse(row('SELECT json FROM meta_cache WHERE cache_key=?', k)); },
    cacheSet(k, v) { run('INSERT INTO meta_cache(cache_key,json) VALUES(?,?) ON CONFLICT(cache_key) DO UPDATE SET json=excluded.json', k, JSON.stringify(v)); },
    cacheInvalidateAggregates(shop) { run("DELETE FROM meta_cache WHERE cache_key LIKE ? AND cache_key NOT LIKE 'account:%' AND cache_key NOT LIKE 'billing:%'", `v3:${shop}:%`); },
    // Statuts
    setStatus(shop, provider, patch) { const prev = store.getStatus(shop, provider) || {}; run('INSERT INTO sync_status(shop,provider,json) VALUES(?,?,?) ON CONFLICT(shop,provider) DO UPDATE SET json=excluded.json', shop, provider, JSON.stringify({ ...prev, ...patch })); },
    getStatus(shop, provider) { return parse(row('SELECT json FROM sync_status WHERE shop=? AND provider=?', shop, provider)); },
    getStatuses() { return rows('SELECT shop,provider,json FROM sync_status').map(r => ({ shop: r.shop, provider: r.provider, ...JSON.parse(r.json) })); },
    // Budgets observés
    recordBudget(shop, date, obs) {
      const prev = parse(row('SELECT json FROM budget_observations WHERE shop=? AND date=?', shop, date));
      const j = { date, firstObservedAt: prev?.firstObservedAt || obs.observedAt, ...obs };
      run('INSERT INTO budget_observations(shop,date,json) VALUES(?,?,?) ON CONFLICT(shop,date) DO UPDATE SET json=excluded.json', shop, date, JSON.stringify(j));
    },
    getBudgets() { return rows('SELECT shop,json FROM budget_observations ORDER BY date DESC').map(r => ({ shop: r.shop, ...JSON.parse(r.json) })); },
    // Trésorerie
    getMovements() { return rows('SELECT json FROM cash_movements').map(parse); },
    getMovement(id) { return parse(row('SELECT json FROM cash_movements WHERE id=?', id)); },
    putMovement(m) { run('INSERT INTO cash_movements(id,json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json', m.id, JSON.stringify(m)); },
    setPayouts(shop, doc) { run('INSERT INTO shopify_payouts(shop,json) VALUES(?,?) ON CONFLICT(shop) DO UPDATE SET json=excluded.json', shop, JSON.stringify(doc)); },
    getPayouts() { return rows('SELECT shop,json FROM shopify_payouts').map(r => ({ shop: r.shop, ...JSON.parse(r.json) })); },
    // Notifications : claim atomique
    claimNotification(key, now) {
      return tx(() => {
        const r = row('SELECT * FROM notifications WHERE key=?', key);
        if (!r) { run('INSERT INTO notifications(key,status,leaseAt,retryAt,lastAt,error) VALUES(?,?,?,?,?,NULL)', key, 'sending', now, null, now); return true; }
        if (r.status === 'sent') return false;
        if (r.status === 'sending' && now - (r.leaseAt || 0) < 300000) return false;
        if (r.status === 'error' && r.retryAt && r.retryAt > now) return false;
        run('UPDATE notifications SET status=?,leaseAt=?,lastAt=? WHERE key=?', 'sending', now, now, key); return true;
      });
    },
    finishNotification(key, ok, now, error = null) {
      run('UPDATE notifications SET status=?,retryAt=?,lastAt=?,error=? WHERE key=?', ok ? 'sent' : 'error', ok ? null : now + 300000, now, ok ? null : String(error).slice(0, 200), key);
    },
    getNotifications(limit = 30) { return rows('SELECT key,status,lastAt,error FROM notifications ORDER BY lastAt DESC LIMIT ?', limit); },
    newId: () => randomUUID(),
    close() { db.close(); }
  };
  return store;
}
