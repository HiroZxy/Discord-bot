// Serveur local Commerce : node:http, liste blanche statique, API JSON, sync horaire, rappels.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { openStore } from './storage.mjs';
import { normalizeShopDomain, testShopify, importShopifyOrders, fetchShopifyPayouts, ConnectorError } from './connectors.mjs';
import { addOrUpdateMetaAccount, syncMetaShop, shopMetaReport, shopEntityDaily, shopHourly, normId } from './meta-accounts.mjs';
import { todayParis, addDays, isIsoDate, daysBetween, DEFAULT_SETTINGS, EXPENSE_CATEGORIES, RECEIPT_SOURCES, cents } from './calculations.mjs';
import { alertsForDay, weekPreview } from './subscriptions.mjs';
import { cashView, confirmMovement, reviewPayout, setPayoutDate, setBalance, setMetaCashSettings } from './cashflow.mjs';
import { runNotificationCheck } from './notifications.mjs';
import { getMe, getChat, findPrivateChats, sendText, validToken, validChatId } from './telegram.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.COMMERCE_HOST || '0.0.0.0';
const MAX_BODY = 2_000_000;

const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
  '/chart.js': ['public/chart.js', 'text/javascript; charset=utf-8'],
  '/icons.js': ['public/icons.js', 'text/javascript; charset=utf-8'],
  '/demo.js': ['public/demo.js', 'text/javascript; charset=utf-8'],
  '/core.js': ['public/core.js', 'text/javascript; charset=utf-8'],
  '/dashboard.js': ['public/dashboard.js', 'text/javascript; charset=utf-8'],
  '/meta.js': ['public/meta.js', 'text/javascript; charset=utf-8'],
  '/pages.js': ['public/pages.js', 'text/javascript; charset=utf-8'],
  '/calculations.mjs': ['calculations.mjs', 'text/javascript; charset=utf-8'],
  '/payments.mjs': ['payments.mjs', 'text/javascript; charset=utf-8'],
  '/subscriptions.mjs': ['subscriptions.mjs', 'text/javascript; charset=utf-8'],
  '/analytics.mjs': ['analytics.mjs', 'text/javascript; charset=utf-8'],
  '/roas.mjs': ['roas.mjs', 'text/javascript; charset=utf-8'],
  '/assets/inter.woff2': ['public/assets/inter.woff2', 'font/woff2'],
  '/assets/shopify.svg': ['public/assets/shopify.svg', 'image/svg+xml'],
  '/assets/meta.svg': ['public/assets/meta.svg', 'image/svg+xml'],
  '/tuto/claude': ['TUTO_CLAUDE.md', 'text/plain; charset=utf-8'],
  '/tuto/tresorerie': ['TUTO_TRESORERIE.md', 'text/plain; charset=utf-8'],
  '/tuto/installation': ['TUTO_INSTALLATION_RAPIDE.md', 'text/plain; charset=utf-8']
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.fbcdn.net https://*.facebook.com https://*.fbsbx.com; connect-src 'self'; font-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY' };

export function allowedHost(hostHeader) {
  if (!hostHeader) return false;
  let h = String(hostHeader).toLowerCase();
  if (h.startsWith('[')) h = h.slice(1, h.indexOf(']')); else h = h.replace(/:\d+$/, '');
  if (h === 'localhost' || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h)) return true;
  const m = h.match(/^172\.(\d+)\.\d+\.\d+$/); return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31;
}
export const isLoopback = addr => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr) || /^127\./.test(addr || '') || /^::ffff:127\./.test(addr || '');

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = m => new HttpError(400, m);

// ---------- Validation de l'état ----------
const isStr = (v, max = 200) => typeof v === 'string' && v.length <= max;
const num = (v, min = -Infinity, max = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
function validateState(st, prev) {
  if (!st || typeof st !== 'object') throw bad('État invalide.');
  if (!['demo', 'live'].includes(st.mode)) throw bad('Mode invalide.');
  for (const k of ['shops', 'expenses', 'receipts', 'subs']) if (!Array.isArray(st[k]) || st[k].length > 20000) throw bad(`Liste ${k} invalide.`);
  const ids = new Set();
  for (const s of st.shops) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(s.id) || ids.has(s.id)) throw bad('Identifiant de boutique invalide.'); ids.add(s.id);
    if (!isStr(s.name, 50) || !s.name.trim()) throw bad('Nom de boutique requis (50 caractères max).');
    if (!isIsoDate(s.launchDate)) throw bad('Date de lancement invalide.');
    for (const m of ['CARTE', 'PAYPAL', 'KLARNA']) { const r = s.paymentRates?.[m]; if (!r || !num(r.percent, 0, 100) || !num(r.fixed, 0, 100)) throw bad(`Grille de paiement ${m} invalide.`); }
    if (!Array.isArray(s.excludedTags) || !s.excludedTags.every(t => isStr(t, 100))) throw bad('Tags exclus invalides.');
    if (!Array.isArray(s.grids)) throw bad('Grilles invalides.');
    for (const g of s.grids) { if (!isIsoDate(g.effective) || !Array.isArray(g.prices) || g.prices.length > 20 || !g.prices.every(p => p === null || num(p, 0, 10000)) || !(g.extra === null || num(g.extra, 0, 10000))) throw bad('Grille fournisseur invalide.'); }
    if (s.unitsByTitle && (typeof s.unitsByTitle !== 'object' || !Object.values(s.unitsByTitle).every(v => Number.isInteger(v) && v >= 0))) throw bad('Correspondance d’unités invalide.');
  }
  const shopOk = v => v === 'Global' || ids.has(v);
  for (const e of st.expenses) { if (!isStr(e.id, 80) || !num(e.amount, 0.0001, 1e7) || !EXPENSE_CATEGORIES.includes(e.category) || !isIsoDate(e.date) || !shopOk(e.shop) || !isStr(e.note || '', 200) || !['demo', 'live'].includes(e.dataset)) throw bad('Dépense invalide.'); }
  for (const r of st.receipts) { if (!num(r.amount, 0.0001, 1e7) || !RECEIPT_SOURCES.includes(r.source) || !isIsoDate(r.date)) throw bad('Encaissement invalide.'); }
  for (const s of st.subs) {
    if (!isStr(s.id, 80) || !isStr(s.name, 100) || !s.name.trim() || !num(s.amount, 0.01, 1e6) || !['EUR', 'USD'].includes(s.currency) || !['monthly', 'annual'].includes(s.frequency)) throw bad('Abonnement invalide.');
    if (!isIsoDate(s.start) || !isIsoDate(s.next) || !(s.cancelled === null || isIsoDate(s.cancelled)) || !shopOk(s.shop) || !isStr(s.notes || '', 500)) throw bad('Dates ou rattachement d’abonnement invalides.');
    if (s.billingDay !== undefined && s.billingDay !== null && !(Number.isInteger(s.billingDay) && s.billingDay >= 1 && s.billingDay <= 31)) throw bad('Jour de prélèvement invalide.');
  }
  const x = st.settings || {};
  if (!(x.goal === null || x.goal === undefined || num(x.goal, 1, 1e9))) throw bad('Objectif invalide.');
  if (x.goalType && !['ca', 'profit'].includes(x.goalType)) throw bad('Type d’objectif invalide.');
  if (!num(x.metaLocationRate, 0, 100)) throw bad('Frais Meta : taux entre 0 et 100.');
  if (!num(x.usdEurRate, 0.000001, 100)) throw bad('Taux USD → EUR invalide.');
  if (typeof x.microSimulationEnabled !== 'boolean' || !num(x.microSimulationRate, 0, 100)) throw bad('Simulation micro invalide.');
  if (!(x.roasReferenceAov === null || x.roasReferenceAov === undefined || num(x.roasReferenceAov, 0.01, 1e6))) throw bad('Panier de référence invalide.');
  if (!(x.roasOrdersPerDay === null || x.roasOrdersPerDay === undefined || num(x.roasOrdersPerDay, 0.01, 1e6))) throw bad('Volume ROAS invalide.');
  if (x.roasReferenceStart && !isIsoDate(x.roasReferenceStart)) throw bad('Début du mix ROAS invalide.');
  if (!isStr(x.bankAccountLabel || '', 60)) throw bad('Libellé de compte invalide.');
  if (x.payoutReceiptRule && !['manual', 'same_day', 'offset', 'two_slots'].includes(x.payoutReceiptRule)) throw bad('Règle de réception invalide.');
  if (x.agentPaymentMode && !['daily', 'grouped'].includes(x.agentPaymentMode)) throw bad('Mode de paiement agent invalide.');
  // Champs protégés : les écritures dédiées priment sur un ancien onglet.
  for (const k of ['availableBalance', 'balanceUpdatedAt', 'cashLastMovementAt', 'payoutReceiptDates', 'metaCash', 'subscriptionSeedVersion', 'cashTrackingStart']) x[k] = k in (prev.settings || {}) ? prev.settings[k] : null;
  delete x.chargeRate;
  const keep = prev.expenses.filter(e => e.cashMovementId && !st.expenses.some(n => n.id === e.id));
  st.expenses.push(...keep);
  st.settings = { ...DEFAULT_SETTINGS, ...x };
  return st;
}

// ---------- Synchronisation ----------
let syncing = false;
export async function syncAll(store, { shopId = 'all', opts = {} } = {}) {
  if (syncing) return { busy: true };
  syncing = true; const results = [];
  try {
    const state = store.getState();
    for (const shop of state.shops.filter(s => shopId === 'all' || s.id === shopId)) {
      const cred = store.getCredential(shop.id, 'shopify');
      if (cred) {
        store.setStatus(shop.id, 'shopify', { running: true });
        try {
          const r = await importShopifyOrders(cred, shop, opts);
          store.upsertOrders(shop.id, r.orders);
          store.setStatus(shop.id, 'shopify', { running: false, lastSync: new Date().toISOString(), error: null, message: `${r.orders.length} commande(s) lues depuis le ${shop.launchDate}.`, timeZone: r.timeZone, allOrders: r.allOrders, payoutFeesAvailable: r.payoutFeesAvailable, feeMessage: r.feeMessage });
          results.push({ shop: shop.id, provider: 'shopify', ok: true, orders: r.orders.length });
          const since = addDays([state.settings.cashTrackingStart, shop.launchDate].filter(Boolean).sort().at(-1), -30);
          try { store.setPayouts(shop.id, await fetchShopifyPayouts(cred, r.token, since, opts)); }
          catch (e) { const prev = store.getPayouts().find(p => p.shop === shop.id) || { available: false, payouts: [], balance: [] }; store.setPayouts(shop.id, { ...prev, shop: undefined, error: e.message, errorAt: new Date().toISOString() }); }
        } catch (e) {
          store.setStatus(shop.id, 'shopify', { running: false, error: e.message });
          results.push({ shop: shop.id, provider: 'shopify', ok: false, error: e.message });
        }
      }
      results.push(...(await syncMetaShop(store, shop, opts)).map(r => ({ shop: shop.id, ...r })));
    }
  } finally { syncing = false; }
  return { results };
}

function connections(store, state) {
  const out = [];
  for (const shop of state.shops) {
    const shopify = store.getCredential(shop.id, 'shopify');
    if (shopify) { const st = store.getStatus(shop.id, 'shopify') || {}; out.push({ shop: shop.id, provider: 'shopify', label: 'Shopify', configured: true, domain: shopify.domain, auth: shopify.auth, lastSync: st.lastSync || null, error: st.error || null, message: st.message || '', feeMessage: st.feeMessage || '', allOrders: st.allOrders ?? null, timeZone: st.timeZone || null, running: !!st.running }); }
    for (const a of store.metaAccounts(shop.id)) { const st = store.getStatus(shop.id, `meta:${a.accountId}`) || {}; out.push({ shop: shop.id, provider: 'meta', accountId: a.accountId, label: `Meta · ${a.name || a.accountId}`, name: a.name || '', configured: true, lastSync: st.lastSync || null, error: st.error || null, message: st.message || '', running: !!st.running }); }
  }
  return out;
}
function telegramStatus(store) {
  const c = store.getCredential('Global', 'telegram'); const st = store.getStatus('Global', 'telegram') || {};
  return { configured: !!(c?.token && c?.chatId), username: st.username || null, lastTest: st.lastTest || null, error: st.error || null };
}
function metaCashInfo(store, state, today) {
  return state.shops.map(shop => {
    const ads = store.getAds().filter(a => a.shopId === shop.id && a.date === today).reduce((t, a) => t + a.spend, 0);
    const budgets = store.getBudgets().filter(b => b.shop.startsWith(shop.id + ':') && b.date === today);
    const accounts = store.metaAccounts(shop.id).map(a => ({ accountId: a.accountId, name: a.name, billing: store.cacheGet(`billing:${shop.id}:${a.accountId}`) }));
    const allBilling = accounts.length && accounts.every(a => a.billing && Number.isFinite(a.billing.amountDue));
    return { shop: shop.id, shopName: shop.name, spendToday: ads, fee: cents(ads * (state.settings.metaLocationRate || 0) / 100), budgetDaily: budgets.length ? budgets.reduce((t, b) => t + (b.daily || 0), 0) : null, budgetObservedAt: budgets.map(b => b.observedAt).sort().at(-1) || null, budgetUnknown: budgets.reduce((t, b) => t + (b.unknown || 0), 0), accounts, amountDueTotal: allBilling ? cents(accounts.reduce((t, a) => t + a.billing.amountDue, 0)) : null, declared: state.settings.metaCash?.[shop.id] || null };
  });
}
function cashFor(store, state) {
  const today = todayParis();
  return cashView({ state, orders: store.getOrders(), payoutsDocs: store.getPayouts(), movements: store.getMovements(), metaInfo: metaCashInfo(store, state, today) });
}
function reportParams(state, q) {
  const shop = state.shops.find(s => s.id === q.get('shopId')); if (!shop) throw bad('Boutique inconnue.');
  const start = q.get('start'), end = q.get('end'), today = todayParis();
  if (!isIsoDate(start) || !isIsoDate(end) || start > end || end > today || daysBetween(start, end) > 730) throw bad('Période invalide (dates ISO, pas de futur, 730 jours max).');
  return { shop, start, end, refresh: q.get('refresh') === '1' };
}

// ---------- Serveur ----------
export function createApp(store, { fetchImpl } = {}) {
  const opts = fetchImpl ? { fetchImpl } : {};
  const routes = {
    'GET /api/state': () => store.getState(),
    'PUT /api/state': ({ body }) => { const prev = store.getState(); store.tx(() => store.putState(validateState(body, prev))); return { ok: true }; },
    'GET /api/data': ({ req }) => {
      const state = store.getState(); const today = todayParis();
      return { orders: store.getOrders(), ads: store.getAds(), connections: connections(store, state), statuses: store.getStatuses().map(s => ({ shop: s.shop, provider: s.provider, lastSync: s.lastSync || null, error: s.error || null, message: s.message || '' })), cash: cashFor(store, state), alertsStatus: alertsForDay(state, today, state.mode), telegram: telegramStatus(store), syncing, local: isLoopback(req.socket.remoteAddress), budgets: store.getBudgets() };
    },
    'POST /api/credentials': async ({ body }) => {
      const state = store.getState(); const shop = state.shops.find(s => s.id === body.shopId); if (!shop) throw bad('Boutique inconnue.');
      if (body.provider === 'shopify') {
        const domain = normalizeShopDomain(body.domain);
        const prev = store.getCredential(shop.id, 'shopify');
        if (prev && prev.domain !== domain) throw bad('Cette boutique est déjà reliée à un autre domaine Shopify : crée une nouvelle boutique plutôt que de changer de domaine.');
        const cred = body.auth === 'token' ? { domain, auth: 'token', token: String(body.token || '').trim() } : { domain, auth: 'client', clientId: String(body.clientId || '').trim(), clientSecret: String(body.clientSecret || '').trim() };
        const info = await testShopify(cred, opts);
        store.setCredential(shop.id, 'shopify', cred);
        store.setStatus(shop.id, 'shopify', { testedAt: new Date().toISOString(), error: null, timeZone: info.timeZone, allOrders: info.allOrders, message: `Accès vérifié : ${info.name} · ${info.currency} · fuseau ${info.timeZone}${info.timeZone !== 'Europe/Paris' ? ' (dates normalisées en Europe/Paris)' : ''}. Permissions : ${info.scopes.join(', ')}.` });
        if (!shop.domain) { shop.domain = domain; store.putState(state); }
        return { ok: true, provider: 'shopify', info: { name: info.name, timeZone: info.timeZone, scopes: info.scopes, allOrders: info.allOrders, payoutScopes: info.payoutScopes } };
      }
      if (body.provider === 'meta') {
        const r = await addOrUpdateMetaAccount(store, shop.id, { accountId: body.accountId, token: String(body.token || '').trim() }, opts);
        return { ok: true, provider: 'meta', account: r };
      }
      throw bad('Fournisseur inconnu.');
    },
    'POST /api/sync': async ({ body }) => syncAll(store, { shopId: body?.shopId || 'all', opts }),
    'GET /api/meta-report': async ({ q }) => {
      const state = store.getState(); const { shop, start, end, refresh } = reportParams(state, q);
      const r = await shopMetaReport(store, shop, start, end, refresh, opts);
      const budgetHistory = Object.values(store.getBudgets().filter(b => b.shop.startsWith(shop.id + ':')).reduce((acc, b) => { const k = b.date; acc[k] = acc[k] || { date: k, shop: shop.id, daily: 0, observedAt: b.observedAt }; acc[k].daily += b.daily || 0; if (b.observedAt > acc[k].observedAt) acc[k].observedAt = b.observedAt; return acc; }, {})).sort((a, b) => b.date.localeCompare(a.date));
      return { ...r, budgetHistory };
    },
    'GET /api/meta-daily': async ({ q }) => {
      const state = store.getState(); const { shop, start, end } = reportParams(state, q);
      const level = q.get('level') || 'account'; const id = q.get('id');
      if (!['account', 'campaign', 'adset', 'ad'].includes(level) || (level !== 'account' && !/^\d{1,30}$/.test(id || ''))) throw bad('Entité invalide.');
      return shopEntityDaily(store, shop, level, id, start, end, opts);
    },
    'GET /api/meta-hourly': async ({ q }) => {
      const state = store.getState(); const shop = state.shops.find(s => s.id === q.get('shopId')); const date = q.get('date');
      if (!shop || !isIsoDate(date) || date > todayParis()) throw bad('Boutique ou date invalide.');
      return shopHourly(store, shop, date, q.get('refresh') === '1', opts);
    },
    'GET /api/alerts': () => {
      const state = store.getState(); const today = todayParis(); const a = alertsForDay(state, today, state.mode);
      return { ...a, preview: weekPreview(state, today, state.mode), telegram: telegramStatus(store), deliveries: store.getNotifications(20) };
    },
    'PUT /api/balance': ({ body }) => ({ ok: true, settings: setBalance(store, body?.amount) }),
    'GET /api/cash': () => cashFor(store, store.getState()),
    'POST /api/cash/confirm': ({ body }) => { const r = confirmMovement(store, body || {}); return { ok: true, duplicate: r.duplicate, movement: r.movement }; },
    'POST /api/cash/review': ({ body }) => ({ ok: true, movement: reviewPayout(store, body?.sourceId) }),
    'PUT /api/cash/payout-date': ({ body }) => ({ ok: true, dates: setPayoutDate(store, body?.sourceId, body?.date) }),
    'PUT /api/cash/meta-settings': ({ body }) => ({ ok: true, metaCash: setMetaCashSettings(store, body || {}) }),
    'POST /api/telegram/chats': async ({ body }) => { const token = body?.token || store.getCredential('Global', 'telegram')?.token; if (!token) throw bad('Colle d’abord le token du bot.'); return { chats: await findPrivateChats(token, opts) }; },
    'POST /api/telegram/config': async ({ body }) => {
      const prev = store.getCredential('Global', 'telegram') || {};
      const token = body?.token ? String(body.token).trim() : prev.token; const chatId = body?.chatId ? String(body.chatId).trim() : prev.chatId;
      if (!validToken(token)) throw bad('Token de bot invalide.'); if (!validChatId(chatId)) throw bad('Chat ID invalide.');
      const me = await getMe(token, opts); await getChat(token, chatId, opts);
      store.setCredential('Global', 'telegram', { token, chatId });
      store.setStatus('Global', 'telegram', { username: me.username || null, error: null, configuredAt: new Date().toISOString() });
      if (typeof body?.enabled === 'boolean') { const st = store.getState(); st.settings.telegramEnabled = body.enabled; store.putState(st); }
      return { ok: true, telegram: telegramStatus(store) };
    },
    'POST /api/telegram/test': async () => {
      const c = store.getCredential('Global', 'telegram'); if (!c?.token || !c?.chatId) throw bad('Aucun bot Telegram enregistré : vérifie et enregistre d’abord.');
      try { await sendText(c.token, c.chatId, 'Commerce · notification de test. Les rappels d’abonnements partent après 9 h (heure de Paris), si l’ordinateur est allumé et connecté.', opts); store.setStatus('Global', 'telegram', { lastTest: new Date().toISOString(), error: null }); }
      catch (e) { store.setStatus('Global', 'telegram', { error: e.message }); throw e; }
      return { ok: true, telegram: telegramStatus(store) };
    }
  };
  const LOOPBACK_ONLY = new Set(['POST /api/credentials', 'POST /api/telegram/chats', 'POST /api/telegram/config', 'POST /api/telegram/test']);

  return async (req, res) => {
    const send = (status, payload, type = 'application/json; charset=utf-8', cache = 'no-store') => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': cache, ...SECURITY });
      res.end(type.startsWith('application/json') ? JSON.stringify(payload) : payload);
    };
    try {
      if (!allowedHost(req.headers.host)) return send(403, { error: 'Hôte non autorisé.' });
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) {
        if (req.headers['sec-fetch-site'] === 'cross-site') return send(403, { error: 'Requête intersite refusée.' });
        if (req.headers.origin) { let oh; try { oh = new URL(req.headers.origin).host; } catch { oh = null; } if (oh !== req.headers.host) return send(403, { error: 'Origine refusée.' }); }
        const key = `${req.method} ${url.pathname}`; const handler = routes[key];
        if (!handler) return send(404, { error: 'Route inconnue.' });
        if (LOOPBACK_ONLY.has(key) && !isLoopback(req.socket.remoteAddress)) return send(403, { error: 'Les accès se saisissent uniquement sur l’ordinateur (localhost), pas depuis le téléphone.' });
        let body = null;
        if (req.method === 'POST' || req.method === 'PUT') {
          const chunks = []; let size = 0;
          for await (const c of req) { size += c.length; if (size > MAX_BODY) return send(413, { error: 'Corps de requête trop volumineux.' }); chunks.push(c); }
          const text = Buffer.concat(chunks).toString('utf8');
          try { body = text ? JSON.parse(text) : {}; } catch { return send(400, { error: 'JSON invalide.' }); }
        }
        const result = await handler({ req, body, q: url.searchParams });
        return send(200, result);
      }
      const entry = STATIC[url.pathname];
      if (!entry || req.method !== 'GET') return send(404, 'Introuvable', 'text/plain; charset=utf-8');
      const file = join(HERE, entry[0]);
      if (!existsSync(file)) return send(404, 'Introuvable', 'text/plain; charset=utf-8');
      res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache', ...SECURITY }); res.end(readFileSync(file));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof ConnectorError ? 502 : 400;
      const msg = e instanceof HttpError || e instanceof ConnectorError ? e.message : (/^[A-ZÀ-ÿ]/.test(e.message || '') && e.message.length < 300 && !/https?:\/\//.test(e.message) ? e.message : 'Erreur interne.');
      if (!(e instanceof HttpError) && !(e instanceof ConnectorError)) console.error('Erreur :', (e.message || '').replace(/https?:\/\/\S+/g, '[url]').slice(0, 200));
      send(status, { error: msg });
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = openStore();
  const server = createServer(createApp(store));
  server.on('error', e => { if (e.code === 'EADDRINUSE') { console.error(`Le port ${PORT} est déjà utilisé. Commerce est peut-être déjà lancé : ouvre http://localhost:${PORT}/ . Aucun processus n’a été arrêté.`); process.exit(2); } throw e; });
  server.listen(PORT, HOST, () => console.log(`Commerce prêt sur http://localhost:${PORT}/ (réseau local : http://[IP_DE_CET_ORDINATEUR]:${PORT}/)`));
  const hasConnections = () => store.listCredentialKeys().some(k => k.provider === 'shopify' || k.provider.startsWith('meta'));
  setInterval(() => { if (store.getState().mode === 'live' && hasConnections()) syncAll(store).catch(() => {}); }, 3600000).unref();
  const check = () => runNotificationCheck(store, { send: (c, text) => sendText(c.token, c.chatId, text) }).catch(e => console.error('Rappels :', e.message));
  check(); setInterval(check, 60000).unref();
  const stop = () => { server.close(); try { store.close(); } catch {} process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
