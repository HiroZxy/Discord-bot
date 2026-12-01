// Connecteurs, stockage, trésorerie, rappels, serveur et MCP — transport réseau simulé, comptes fictifs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { importShopifyOrders, normalizeOrder, normalizeShopDomain, httpJson, testShopify } from './connectors.mjs';
import { metaPaged, metaDailySpend, metaHourly } from './meta-reports.mjs';
import { openStore } from './storage.mjs';
import { syncMetaShop } from './meta-accounts.mjs';
import { confirmMovement, reviewPayout, setBalance } from './cashflow.mjs';
import { buildPayoutCalendar } from './payout-calendar.mjs';
import { runNotificationCheck } from './notifications.mjs';
import { sendText, findPrivateChats } from './telegram.mjs';
import { createApp, allowedHost } from './server.mjs';
import { createMcpHandler } from './mcp-commerce.mjs';
import { makeReader } from './commerce-reader.mjs';
import { mergeConfig } from './install-claude.mjs';
import { launchAgentPlist } from './install-startup.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'commerce-test-'));
const json = (body, status = 200) => ({ status, text: async () => JSON.stringify(body) });
const noSleep = async () => {};
const node = (id, extra = {}) => ({ id: `gid://shopify/Order/${id}`, name: '#' + id, createdAt: '2026-03-10T10:00:00Z', processedAt: '2026-03-10T10:00:00Z', test: false, tags: [], displayFinancialStatus: 'PAID', totalReceivedSet: { shopMoney: { amount: '42.00', currencyCode: 'EUR' } }, totalRefundedSet: { shopMoney: { amount: '0', currencyCode: 'EUR' } }, lineItems: { nodes: [{ quantity: 1, title: 'Article X', variantTitle: null }], pageInfo: { hasNextPage: false } }, transactions: [{ id: `gid://shopify/OrderTransaction/${id}1`, kind: 'SALE', status: 'SUCCESS', gateway: 'shopify_payments', paymentDetails: { __typename: 'CardPaymentDetails', company: 'Visa' }, amountSet: { shopMoney: { amount: '42', currencyCode: 'EUR' } }, fees: [{ amount: { amount: '0.80', currencyCode: 'EUR' } }] }], ...extra });

function shopifyMock({ currency = 'EUR', throttleOnce = false } = {}) {
  const calls = []; let throttled = false;
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url.endsWith('/oauth/access_token')) return json({ access_token: 'tok-fictif' });
    const { query, variables } = JSON.parse(init.body);
    if (throttleOnce && !throttled) { throttled = true; return json({ errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] }); }
    if (query.includes('accessScopes') && !query.includes('Orders')) return json({ data: { shop: { name: 'Boutique test', currencyCode: currency, ianaTimezone: 'Europe/Paris' }, currentAppInstallation: { accessScopes: [{ handle: 'read_orders' }] }, orders: { nodes: [] } } });
    if (query.startsWith('query Orders')) {
      if (!variables.after) return json({ data: { orders: { nodes: [node(1, { lineItems: { nodes: [{ quantity: 1, title: 'Article X' }], pageInfo: { hasNextPage: true, endCursor: 'L1' } } })], pageInfo: { hasNextPage: true, endCursor: 'P2' } } } });
      return json({ data: { orders: { nodes: [node(2, { displayFinancialStatus: 'REFUNDED', totalRefundedSet: { shopMoney: { amount: '42', currencyCode: 'EUR' } } })], pageInfo: { hasNextPage: false, endCursor: null } } } });
    }
    if (query.startsWith('query Lines')) return json({ data: { order: { lineItems: { nodes: [{ quantity: 2, title: 'Article X' }], pageInfo: { hasNextPage: false } } } } });
    return json({ data: {} });
  };
  return { fetchImpl, calls };
}
const SHOP = { id: 'fx-1', name: 'Boutique test', launchDate: '2026-03-01' };
const CRED = { domain: 'boutique-test.myshopify.com', auth: 'client', clientId: 'cid', clientSecret: 'csec' };

test('15. Shopify : pagination commandes et lignes, frais exacts, refus devise, reprise THROTTLED', async () => {
  const { fetchImpl, calls } = shopifyMock({ throttleOnce: true });
  const r = await importShopifyOrders(CRED, SHOP, { fetchImpl, sleep: noSleep });
  assert.equal(r.orders.length, 2); assert.equal(r.orders[0].lines.length, 2); assert.equal(r.orders[0].realFees, 0.8); assert.equal(r.orders[1].refunds, 42);
  assert.ok(calls.every(u => u.startsWith('https://boutique-test.myshopify.com/admin/')));
  assert.match(r.feeMessage, /non accordée/);
  await assert.rejects(testShopify(CRED, { fetchImpl: shopifyMock({ currency: 'USD' }).fetchImpl }), /EUR/);
  assert.throws(() => normalizeShopDomain('https://evil.com/x'), /invalide/); assert.equal(normalizeShopDomain('HTTPS://Ma-Boutique.myshopify.com/'), 'ma-boutique.myshopify.com');
});
test('15. retry HTTP 429 puis erreurs assainies ; redirection refusée', async () => {
  let n = 0; const waits = [];
  const r = await httpJson('https://x.test/', { fetchImpl: async () => (++n < 3 ? json({}, 429) : json({ ok: 1 })), sleep: async ms => waits.push(ms) });
  assert.equal(r.json.ok, 1); assert.deepEqual(waits, [1000, 2000]);
  await assert.rejects(httpJson('https://x.test/', { fetchImpl: async () => ({ status: 302, text: async () => '' }) }), /redirection/);
});
test('15. Meta : curseur suivi sans URL externe, page suivante sans curseur refusée, token en en-tête', async () => {
  const urls = []; const heads = [];
  const fetchImpl = async (url, init) => { urls.push(url); heads.push(init.headers.Authorization); const after = new URL(url).searchParams.get('after'); return json(after ? { data: [{ date_start: '2026-03-02', spend: '5' }] } : { data: [{ date_start: '2026-03-01', spend: '10' }], paging: { cursors: { after: 'C2' }, next: 'https://evil.example/steal' } }); };
  const rows = await metaPaged('act_123/insights', {}, 'tok', { fetchImpl });
  assert.equal(rows.length, 2); assert.ok(urls.every(u => u.startsWith('https://graph.facebook.com/v26.0/') && !u.includes('tok'))); assert.ok(heads.every(h => h === 'Bearer tok'));
  await assert.rejects(metaPaged('act_1/x', {}, 't', { fetchImpl: async () => json({ data: [], paging: { next: 'https://graph.facebook.com/n' } }) }), /sans curseur/);
  await assert.rejects(metaDailySpend({ accountId: '1', token: 't' }, '2026-03-01', '2026-03-02', { fetchImpl: async () => json({ currency: 'EUR', timezone_name: 'America/New_York' }) }), /Europe\/Paris/);
  await assert.rejects(metaPaged('act_1/x', {}, 't', { fetchImpl: async () => json({ error: { code: 190 } }, 400) }), /expiré/);
});
test('9. Meta horaire : 24 tranches', async () => {
  const h = await metaHourly({ accountId: '1', token: 't' }, '2026-03-01', { fetchImpl: async () => json({ data: [{ spend: '2.5', hourly_stats_aggregated_by_advertiser_time_zone: '13:00:00 - 13:59:59' }] }) });
  assert.equal(h.length, 24); assert.equal(h[13], 2.5); assert.equal(h[0], 0);
});
test('16. stockage chiffré, UPSERT idempotent, frais exacts conservés, demo/live séparé', () => {
  const dir = tmp(); const s = openStore(dir);
  s.setCredential('fx-1', 'shopify', { domain: 'a.myshopify.com', clientSecret: 'TRES-SECRET-123' });
  assert.ok(!readFileSync(join(dir, 'commerce.sqlite')).includes('TRES-SECRET-123'));
  assert.equal(s.getCredential('fx-1', 'shopify').clientSecret, 'TRES-SECRET-123');
  s.upsertOrders('fx-1', [{ id: 'o1', gross: 42, realFees: 0.8, realFeeSource: 'balance_transactions' }]);
  s.upsertOrders('fx-1', [{ id: 'o1', gross: 42, realFees: null }]);
  assert.equal(s.getOrders().length, 1); assert.equal(s.getOrders()[0].realFees, 0.8);
  assert.equal(s.getState().mode, 'live'); assert.equal(s.getState().expenses.length, 0, 'aucune donnée fictive en mode réel'); s.close();
});
test('5.8.b multi-comptes Meta : resync stable, compte bloqué conservé, migration legacy unique', async () => {
  const dir = tmp(); const s = openStore(dir);
  s.setCredential('fx-1', 'meta:111', { accountId: '111', token: 'tA'.repeat(15), name: 'A' });
  s.setCredential('fx-1', 'meta:222', { accountId: '222', token: 'tB'.repeat(15), name: 'B' });
  let blockA = false;
  const fetchImpl = async (url, init) => {
    const tok = init.headers.Authorization; const u = new URL(url);
    if (blockA && tok.includes('tA')) return json({ error: { code: 190 } }, 400);
    if (u.pathname.endsWith('/insights')) return json({ data: [{ date_start: '2026-03-10', spend: tok.includes('tA') ? '100' : '20' }] });
    if (u.pathname.match(/act_\d+$/)) return json({ currency: 'EUR', timezone_name: 'Europe/Paris', balance: '1234' });
    return json({ data: [] });
  };
  const shop = { id: 'fx-1', launchDate: '2026-03-10' }; const now = new Date('2026-03-10T15:00:00Z');
  await syncMetaShop(s, shop, { fetchImpl }, now); await syncMetaShop(s, shop, { fetchImpl }, now);
  const sum = () => s.getAds().filter(a => a.date === '2026-03-10').reduce((t, a) => t + a.spend, 0);
  assert.equal(sum(), 120);
  blockA = true; const r = await syncMetaShop(s, shop, { fetchImpl }, now);
  assert.equal(sum(), 120, 'A bloqué : historique conservé'); assert.ok(r.some(x => !x.ok) && r.some(x => x.ok));
  assert.match(s.getStatus('fx-1', 'meta:111').message, /Historique conservé/);
  assert.equal(s.cacheGet('billing:fx-1:222').amountDue, 12.34); s.close();
  // Migration legacy : ancienne table ads → compte connu, une fois ; un import vide ne ressuscite rien.
  const d2 = tmp(); const s2 = openStore(d2); s2.db.prepare('INSERT INTO ads(shop,date,json) VALUES(?,?,?)').run('fx-1', '2026-03-09', JSON.stringify({ spend: 50 })); s2.close();
  const s3 = openStore(d2); assert.equal(s3.getAds().length, 1); s3.replaceMetaRange('fx-1', 'legacy', '2026-03-01', '2026-03-10', []); s3.close();
  const s4 = openStore(d2); assert.equal(s4.getAds().length, 0, 'pas de résurrection après redémarrage'); s4.close();
});
test('5.8.a-5/6 trésorerie : confirmation idempotente, déjà compris, solde inconnu, pas de seconde charge', () => {
  const s = openStore(tmp()); const now = new Date('2026-03-10T10:00:00Z');
  const base = { kind: 'supplier', sourceId: 'supplier:shop-1:2026-03-09', shop: 'shop-1', amount: 20, date: '2026-03-10' };
  confirmMovement(s, { ...base, requestId: 'req-00000001' }, now);
  assert.equal(s.getState().settings.availableBalance, null, 'solde inconnu reste null');
  setBalance(s, 100, now);
  const s2 = { ...base, sourceId: 'supplier:shop-1:2026-03-10', requestId: 'req-00000002' };
  confirmMovement(s, s2, now); confirmMovement(s, s2, now); confirmMovement(s, { ...s2, requestId: 'req-00000003' }, now);
  assert.equal(s.getState().settings.availableBalance, 80, 'un seul impact');
  confirmMovement(s, { kind: 'other_in', shop: 'Global', amount: 30, date: '2026-03-10', requestId: 'req-00000004', included: true }, now);
  assert.equal(s.getState().settings.availableBalance, 80, 'déjà compris : zéro impact');
  confirmMovement(s, { kind: 'personal', shop: 'Global', amount: 10, date: '2026-03-10', requestId: 'req-00000005' }, now);
  assert.equal(s.getState().expenses.length, 0, 'personnelle : compte seulement');
  confirmMovement(s, { kind: 'other_out', shop: 'Global', amount: 15, date: '2026-03-10', requestId: 'req-00000006' }, now);
  assert.equal(s.getState().expenses.length, 1); assert.equal(s.getState().settings.availableBalance, 55);
  assert.throws(() => confirmMovement(s, { kind: 'payout', sourceId: 'supplier:x:y', amount: 5, date: '2026-03-10', requestId: 'req-00000007' }, now), /incompatible/);
  assert.throws(() => confirmMovement(s, { kind: 'other_in', amount: 5, date: '2026-03-11', requestId: 'req-00000008' }, now), /future/);
  reviewPayout(s, 'payout:shop-1:9', now); assert.equal(s.getState().settings.availableBalance, 55, 'pas reçu : solde inchangé');
  s.close();
});
test('5.8.a-8 calendrier deux créneaux (exemple fictif) : le lundi reçoit 25 + 35 + 80', () => {
  const p = [{ id: 'a', shopId: 's', date: '2026-03-06', issuedAt: '2026-03-06T08:00:00Z', status: 'PAID', direction: 'DEPOSIT', amount: 40 }, { id: 'b', shopId: 's', date: '2026-03-06', issuedAt: '2026-03-06T15:00:00Z', status: 'PAID', direction: 'DEPOSIT', amount: 25 }, { id: 'c', shopId: 's', date: '2026-03-07', issuedAt: '2026-03-07T08:00:00Z', status: 'PAID', direction: 'DEPOSIT', amount: 35 }, { id: 'd', shopId: 's', date: '2026-03-09', issuedAt: '2026-03-09T08:00:00Z', status: 'PAID', direction: 'DEPOSIT', amount: 80 }];
  const cal = buildPayoutCalendar(p, { payoutReceiptRule: 'two_slots' }, '2026-03-06');
  assert.equal(cal.find(x => x.id === 'a').expectedDate, '2026-03-06');
  assert.equal(cal.filter(x => x.expectedDate === '2026-03-09').reduce((t, x) => t + x.amount, 0), 140);
  const fixed = buildPayoutCalendar(p, { payoutReceiptRule: 'two_slots', payoutReceiptDates: { 'payout:s:d': '2026-03-10' } }, '2026-03-06');
  assert.equal(fixed.find(x => x.id === 'd').expectedDate, '2026-03-10');
  const conf = buildPayoutCalendar(p, { payoutReceiptRule: 'two_slots' }, '2026-03-12', [{ sourceId: 'payout:s:a', status: 'confirmed', date: '2026-03-06', amount: 40 }]);
  assert.equal(conf.find(x => x.id === 'a').bankStatus, 'received'); assert.equal(conf.find(x => x.id === 'b').bankStatus, 'to_check', 'PAID ≠ reçu');
});
test('19-20. rappels : rien avant 9 h, envoi unique malgré deux processus, reprise après erreur', async () => {
  const dir = tmp(); const s = openStore(dir);
  const st = s.getState(); st.subs.push({ id: 'z', name: 'Outil fictif', amount: 9, currency: 'EUR', frequency: 'monthly', start: '2026-01-01', next: '2026-01-11', billingDay: 11, shop: 'Global', cancelled: null, dataset: 'live' }); s.putState(st);
  s.setCredential('Global', 'telegram', { token: '123456:' + 'A'.repeat(35), chatId: '42' });
  const sent = []; const send = async (c, text) => { sent.push(text); };
  assert.equal((await runNotificationCheck(s, { now: new Date('2026-03-10T07:30:00Z'), send })).skipped, 'before9'); // 8 h 30 Paris (hiver)
  const s2 = openStore(dir);
  await Promise.all([runNotificationCheck(s, { now: new Date('2026-03-10T08:05:00Z'), send }), runNotificationCheck(s2, { now: new Date('2026-03-10T08:05:00Z'), send })]);
  assert.equal(sent.length, 1); assert.match(sent[0], /Dans 1 jour : Outil fictif/);
  await runNotificationCheck(s, { now: new Date('2026-03-10T08:30:00Z'), send }); assert.equal(sent.length, 1, 'succès conservé');
  // Erreur → reprise après 5 min ; aucun secret dans le message d’erreur.
  const d3 = tmp(); const s3 = openStore(d3); s3.putState(s.getState()); s3.setCredential('Global', 'telegram', { token: '123456:' + 'A'.repeat(35), chatId: '42' });
  const fail = async () => { throw new Error('réseau'); };
  await runNotificationCheck(s3, { now: new Date('2026-03-10T08:00:00Z'), send: fail });
  await runNotificationCheck(s3, { now: new Date('2026-03-10T08:02:00Z'), send }); assert.equal(sent.length, 1, 'délai de reprise 5 min');
  await runNotificationCheck(s3, { now: new Date('2026-03-10T08:06:00Z'), send }); assert.equal(sent.length, 2);
  // Transport simulé : bon destinataire, texte brut, token jamais renvoyé dans l’erreur.
  const bodies = [];
  await sendText('123456:' + 'B'.repeat(35), '42', 'Bonjour', { fetchImpl: async (u, i) => { bodies.push(JSON.parse(i.body)); return json({ ok: true, result: {} }); } });
  assert.equal(bodies[0].chat_id, '42'); assert.equal(bodies[0].parse_mode, undefined);
  await assert.rejects(sendText('123456:' + 'B'.repeat(35), '42', 'x', { fetchImpl: async () => json({ ok: false, description: 'bad token 123456:' + 'B'.repeat(35) }, 400) }), e => !e.message.includes('BBBB'));
  const chats = await findPrivateChats('123456:' + 'B'.repeat(35), { fetchImpl: async () => json({ ok: true, result: [{ message: { chat: { id: 1, type: 'private', first_name: 'Moi' } } }, { message: { chat: { id: 1, type: 'private' } } }, { message: { chat: { id: -5, type: 'group' } } }] }) });
  assert.deepEqual(chats.map(c => c.id), ['1']);
  s.close(); s2.close(); s3.close();
});
async function startApp(store) {
  const srv = createServer(createApp(store)); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { srv, base: `http://127.0.0.1:${srv.address().port}` };
}
test('2.4 serveur : hôtes, origine, état sans secret, validation, statique en liste blanche', async () => {
  const store = openStore(tmp()); store.setCredential('shop-1', 'shopify', { domain: 'a.myshopify.com', auth: 'token', token: 'shpat_SECRET_VALUE' });
  const { srv, base } = await startApp(store);
  try {
    assert.ok(allowedHost('localhost:3000') && allowedHost('192.168.1.20:3000') && allowedHost('172.20.0.1') && !allowedHost('172.40.0.1') && !allowedHost('evil.com'));
    const data = await (await fetch(base + '/api/data')).text(); assert.ok(!data.includes('SECRET_VALUE'));
    assert.equal((await fetch(base + '/api/data', { headers: { Origin: 'https://evil.com' } })).status, 403);
    assert.equal((await fetch(base + '/data/commerce.sqlite')).status, 404); assert.equal((await fetch(base + '/server.mjs')).status, 404);
    const st = await (await fetch(base + '/api/state')).json(); st.settings.metaLocationRate = 150;
    assert.equal((await fetch(base + '/api/state', { method: 'PUT', body: JSON.stringify(st) })).status, 400);
    st.settings.metaLocationRate = 3; st.settings.availableBalance = 999999; st.settings.microSimulationEnabled = true;
    assert.equal((await fetch(base + '/api/state', { method: 'PUT', body: JSON.stringify(st) })).status, 200);
    const after = await (await fetch(base + '/api/state')).json(); assert.equal(after.settings.availableBalance, null, 'solde protégé contre un ancien onglet'); assert.equal(after.settings.microSimulationEnabled, true);
    const res = await fetch(base + '/'); assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/); assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(base + '/api/meta-report?shopId=shop-1&start=2026-01-01&end=2099-01-01')).status, 400);
  } finally { srv.close(); store.close(); }
});
test('13 MCP : JSON-RPC stdio, neuf outils lecture seule, paramètres arbitraires refusés, mêmes totaux', async () => {
  const store = openStore(tmp()); const { srv, base } = await startApp(store);
  try {
    const h = createMcpHandler(makeReader({ base }));
    const init = await h({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }); assert.equal(init.result.serverInfo.name, 'commerce');
    assert.equal(await h({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    const list = await h({ jsonrpc: '2.0', id: 2, method: 'tools/list' }); assert.equal(list.result.tools.length, 9);
    const dash = await h({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'commerce_dashboard', arguments: { start: '2026-11-01', end: '2026-11-02' } } });
    assert.equal(dash.result.isError, false); assert.equal(JSON.parse(dash.result.content[0].text).totals.net, 0);
    const bad = await h({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'commerce_orders', arguments: { url: 'https://evil.com' } } }); assert.equal(bad.result.isError, true);
    const sql = await h({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'commerce_meta_daily', arguments: { shopId: 'shop-1', level: 'ad', id: '1; DROP' } } }); assert.equal(sql.result.isError, true);
    assert.equal((await h({ jsonrpc: '2.0', id: 6, method: 'resources/write' })).error.code, -32601);
    const status = await h({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'commerce_status' } }); assert.doesNotMatch(status.result.content[0].text, /token|secret/i);
    // Transport stdio réel.
    const child = spawn(process.execPath, ['mcp-commerce.mjs'], { env: { ...process.env, COMMERCE_URL: base } });
    const out = await new Promise((resolve, reject) => { let buf = ''; child.stdout.on('data', d => { buf += d; if (buf.includes('\n')) { child.kill(); resolve(buf); } }); child.on('error', reject); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n'); });
    assert.equal(JSON.parse(out.split('\n')[0]).result.tools.length, 9);
  } finally { srv.close(); store.close(); }
});
test('installation : configuration Claude conservée, plist échappé', () => {
  const merged = mergeConfig({ mcpServers: { autre: { command: 'x' } }, theme: 'dark' }, { command: '/n', args: ['/a b/mcp-commerce.mjs'] });
  assert.deepEqual(Object.keys(merged.mcpServers).sort(), ['autre', 'commerce']); assert.equal(merged.theme, 'dark');
  const pl = launchAgentPlist({ label: 'fr.commerce.app', node: '/usr/local/bin/node', script: '/Users/a/Dossier é & co/server.mjs', dir: '/Users/a/Dossier é & co', port: 3000 });
  assert.match(pl, /Dossier é &amp; co/); assert.match(pl, /<key>KeepAlive<\/key><true\/>/); assert.match(pl, /RunAtLoad/);
});

test('lignes : expédition et prix unitaire importés (cadeau numérique)', () => {
  const o = normalizeOrder(node(9, { lineItems: { nodes: [
    { quantity: 2, title: 'Article X', variantTitle: null, requiresShipping: true, originalUnitPriceSet: { shopMoney: { amount: '19.95' } } },
    { quantity: 1, title: 'Guida', variantTitle: 'Omaggio', requiresShipping: false, originalUnitPriceSet: { shopMoney: { amount: '0.0' } } },
    { quantity: 1, title: 'Ancien format' }
  ], pageInfo: { hasNextPage: false } } }), 'fx-1');
  assert.deepEqual(o.lines.map(l => [l.requiresShipping, l.unitPrice]), [[true, 19.95], [false, 0], [null, null]]);
});
