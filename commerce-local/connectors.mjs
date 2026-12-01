// Transport HTTP sûr + connecteur Shopify Admin GraphQL (lecture seule).
import { parisDate, cents } from './calculations.mjs';
import { classifyPayment, applyBalanceFees } from './payments.mjs';

export const SHOPIFY_API_VERSION = '2026-10';
export class ConnectorError extends Error { constructor(message, kind = 'error') { super(message); this.kind = kind; } }

const defaultSleep = ms => new Promise(r => setTimeout(r, ms));
// Requête JSON : timeout 30 s, pas de redirection, 3 reprises après limitation (1 s, 2 s, 4 s).
export async function httpJson(url, { method = 'GET', headers = {}, body, timeout = 30000, fetchImpl = globalThis.fetch, sleep = defaultSleep, isThrottled = () => false, label = 'Service' } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res, json = null;
    try {
      res = await fetchImpl(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      throw new ConnectorError(`${label} injoignable (${e.name === 'TimeoutError' ? 'délai dépassé' : 'réseau'}).`, 'network');
    }
    if (res.status >= 300 && res.status < 400) throw new ConnectorError(`${label} a demandé une redirection, refusée par sécurité.`);
    const text = await res.text();
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    const throttled = res.status === 429 || isThrottled(json);
    if (throttled && attempt < 3) { await sleep(1000 * 2 ** attempt); continue; }
    if (throttled) throw new ConnectorError(`${label} limite temporairement les requêtes. Réessaie dans quelques minutes.`, 'throttled');
    return { status: res.status, json };
  }
}

// ---------- Shopify ----------
export function normalizeShopDomain(input) {
  const d = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!/^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(d)) throw new ConnectorError('Domaine Shopify interne invalide : utilise la forme nom-boutique.myshopify.com, sans chemin ni port.');
  return d;
}
function shopifyHttpError(status, json) {
  if (status === 401) return new ConnectorError('Accès Shopify refusé ou expiré : vérifie les identifiants de l’application.', 'auth');
  if (status === 403) return new ConnectorError('Permissions Shopify insuffisantes pour cette lecture.', 'permission');
  if (status === 404) return new ConnectorError('Boutique Shopify introuvable pour ce domaine.');
  if (status >= 400) return new ConnectorError(`Shopify a répondu une erreur (${status}).`);
  return null;
}
export async function shopifyAccessToken(cred, opts = {}) {
  const domain = normalizeShopDomain(cred.domain);
  if (cred.auth === 'token') { if (!cred.token) throw new ConnectorError('Token Admin API manquant.'); return cred.token; }
  if (!cred.clientId || !cred.clientSecret) throw new ConnectorError('Client ID et Client secret requis.');
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: cred.clientId, client_secret: cred.clientSecret }).toString();
  const { status, json } = await httpJson(`https://${domain}/admin/oauth/access_token`, { ...opts, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, label: 'Shopify' });
  if (status === 400 || status === 401) throw new ConnectorError('Shopify a refusé ces identifiants. Vérifie que l’app et la boutique sont dans la même organisation et que la version est installée.', 'auth');
  const err = shopifyHttpError(status, json); if (err) throw err;
  if (!json?.access_token) throw new ConnectorError('Shopify n’a pas renvoyé de jeton d’accès.');
  return json.access_token;
}
export async function shopifyGraphql(cred, token, query, variables = {}, opts = {}) {
  const domain = normalizeShopDomain(cred.domain);
  const { status, json } = await httpJson(`https://${domain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    ...opts, method: 'POST', label: 'Shopify', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }), isThrottled: j => (j?.errors || []).some?.(e => e?.extensions?.code === 'THROTTLED')
  });
  const err = shopifyHttpError(status, json); if (err) throw err;
  if (json?.errors?.length) {
    const denied = json.errors.find(e => e?.extensions?.code === 'ACCESS_DENIED');
    if (denied) throw new ConnectorError(`Permission Shopify manquante pour ${denied.path?.join('.') || 'ce champ'}.`, 'permission');
    throw new ConnectorError('Requête Shopify refusée : ' + String(json.errors[0]?.message || 'erreur').slice(0, 160));
  }
  return json?.data;
}
export const Q_TEST = 'query { shop { name currencyCode ianaTimezone } currentAppInstallation { accessScopes { handle } } orders(first:1) { nodes { id } } }';
export const Q_SHOP = 'query {shop{name currencyCode ianaTimezone} currentAppInstallation{accessScopes{handle}}}';
export const Q_ORDERS = 'query Orders($after:String,$filter:String!){ orders(first:20,after:$after,sortKey:CREATED_AT,query:$filter){ nodes{id name createdAt processedAt test tags displayFinancialStatus totalReceivedSet{shopMoney{amount currencyCode}} totalRefundedSet{shopMoney{amount currencyCode}} lineItems(first:10){nodes{quantity title variantTitle requiresShipping originalUnitPriceSet{shopMoney{amount}}} pageInfo{hasNextPage endCursor}} transactions(first:10){id kind status gateway formattedGateway amountSet{shopMoney{amount currencyCode}} paymentDetails{__typename ... on CardPaymentDetails{company wallet paymentMethodName} ... on LocalPaymentMethodsPaymentDetails{paymentMethodName}} fees{amount{amount currencyCode}}}} pageInfo{hasNextPage endCursor}}}';
export const Q_PAYMENTS = 'query Payments($id:ID!){order(id:$id){transactions(first:250){id kind status gateway formattedGateway amountSet{shopMoney{amount currencyCode}} paymentDetails{__typename ... on CardPaymentDetails{company wallet paymentMethodName} ... on LocalPaymentMethodsPaymentDetails{paymentMethodName}} fees{amount{amount currencyCode}}}}}';
export const Q_LINES = 'query Lines($id:ID!,$after:String!){order(id:$id){lineItems(first:250,after:$after){nodes{quantity title variantTitle requiresShipping originalUnitPriceSet{shopMoney{amount}}} pageInfo{hasNextPage endCursor}}}}';
export const Q_BALANCE = 'query BalanceFees($after:String,$filter:String!){shopifyPaymentsAccount{balanceTransactions(first:100,after:$after,query:$filter){nodes{id type test amount{amount currencyCode} fee{amount currencyCode} associatedOrder{id} sourceOrderTransactionId} pageInfo{hasNextPage endCursor}}}}';
export const Q_PAYOUTS = 'query CashPayouts($after: String, $filter: String!) { shopifyPaymentsAccount { balance { amount currencyCode } payouts(first: 100, after: $after, query: $filter) { nodes { id issuedAt status transactionType net { amount currencyCode } } pageInfo { hasNextPage endCursor } } } }';

export async function testShopify(cred, opts = {}) {
  const token = await shopifyAccessToken(cred, opts);
  const data = await shopifyGraphql(cred, token, Q_TEST, {}, opts);
  if (data.shop.currencyCode !== 'EUR') throw new ConnectorError(`Devise de la boutique ${data.shop.currencyCode} : cette version ne gère que l’EUR.`);
  const scopes = (data.currentAppInstallation?.accessScopes || []).map(s => s.handle);
  if (!scopes.includes('read_orders')) throw new ConnectorError('La permission read_orders n’est pas accordée à l’installation.', 'permission');
  return { name: data.shop.name, currency: data.shop.currencyCode, timeZone: data.shop.ianaTimezone, scopes, allOrders: scopes.includes('read_all_orders'), payoutScopes: scopes.filter(s => s.startsWith('read_shopify_payments')), hasOrders: (data.orders?.nodes || []).length > 0 };
}
const money = set => { const m = set?.shopMoney; if (!m) return 0; if (m.currencyCode !== 'EUR') throw new ConnectorError('Commande en devise autre qu’EUR : import refusé.'); return Number(m.amount) || 0; };
export function normalizeOrder(node, shopId, allTransactions = null, allLines = null) {
  const txs = (allTransactions || node.transactions || []);
  const sales = txs.filter(t => t.status === 'SUCCESS' && (t.kind === 'SALE' || t.kind === 'CAPTURE'));
  const payments = sales.map(t => ({ id: t.id, amount: t.amountSet?.shopMoney ? Number(t.amountSet.shopMoney.amount) : null, gateway: t.gateway || '', formattedGateway: t.formattedGateway || '', paymentDetails: t.paymentDetails ? { __typename: t.paymentDetails.__typename, paymentMethodName: t.paymentDetails.paymentMethodName, wallet: t.paymentDetails.wallet, company: t.paymentDetails.company } : null }));
  const cls = payments.map(p => classifyPayment(p)); const methods = [...new Set(cls.map(c => c.method))];
  const paymentMethod = methods.length === 1 ? methods[0] : 'CARTE';
  const paymentRecognized = methods.length === 1 && cls.length > 0 && cls.every(c => c.recognized);
  let realFees = null;
  if (sales.length && sales.every(t => Array.isArray(t.fees) && t.fees.length && t.fees.every(f => f.amount?.currencyCode === 'EUR'))) realFees = cents(sales.reduce((s, t) => s + t.fees.reduce((a, f) => a + Number(f.amount.amount), 0), 0));
  const status = node.displayFinancialStatus;
  return {
    shopId, id: node.id, name: node.name, date: parisDate(node.processedAt || node.createdAt),
    gross: money(node.totalReceivedSet), refunds: money(node.totalRefundedSet),
    paid: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(status), test: !!node.test, excluded: false,
    tags: node.tags || [], lines: (allLines || node.lineItems?.nodes || []).map(l => ({ quantity: l.quantity, title: l.title, variantTitle: l.variantTitle ?? null, requiresShipping: typeof l.requiresShipping === 'boolean' ? l.requiresShipping : null, unitPrice: l.originalUnitPriceSet?.shopMoney ? Number(l.originalUnitPriceSet.shopMoney.amount) : null })),
    units: null, payments, paymentMethod, paymentRecognized, realFees, realFeeSource: realFees === null ? null : 'order_transactions', gateways: [...new Set(sales.map(t => t.gateway).filter(Boolean))]
  };
}
export async function importShopifyOrders(cred, shop, opts = {}) {
  const token = await shopifyAccessToken(cred, opts);
  const info = await shopifyGraphql(cred, token, Q_SHOP, {}, opts);
  if (info.shop.currencyCode !== 'EUR') throw new ConnectorError('Devise de la boutique autre qu’EUR : import refusé.');
  const scopes = (info.currentAppInstallation?.accessScopes || []).map(s => s.handle);
  const orders = []; let after = null;
  for (let page = 0; ; page++) {
    if (page >= 2000) throw new ConnectorError('Plus de 2 000 pages de commandes : import interrompu (un export CSV serait nécessaire, non pris en charge pour l’instant).');
    const data = await shopifyGraphql(cred, token, Q_ORDERS, { after, filter: `created_at:>=${shop.launchDate}` }, opts);
    const conn = data.orders;
    for (const node of conn.nodes) {
      let txs = node.transactions, lines = node.lineItems?.nodes || [];
      if ((txs || []).length >= 10) {
        const full = await shopifyGraphql(cred, token, Q_PAYMENTS, { id: node.id }, opts);
        txs = full.order?.transactions || [];
        if (txs.length >= 250) throw new ConnectorError(`Commande ${node.name} : plus de 250 transactions, import refusé pour éviter une troncature.`);
      }
      let lp = node.lineItems?.pageInfo;
      while (lp?.hasNextPage) {
        if (!lp.endCursor) throw new ConnectorError('Curseur de lignes manquant.');
        const more = await shopifyGraphql(cred, token, Q_LINES, { id: node.id, after: lp.endCursor }, opts);
        lines = lines.concat(more.order.lineItems.nodes); lp = more.order.lineItems.pageInfo;
      }
      orders.push(normalizeOrder(node, shop.id, txs, lines));
    }
    if (!conn.pageInfo.hasNextPage) break;
    if (!conn.pageInfo.endCursor) throw new ConnectorError('Curseur de commandes manquant.');
    after = conn.pageInfo.endCursor;
  }
  // Frais de règlement (prioritaires) — un échec ne bloque pas les commandes.
  let payoutFeesAvailable = false, feeMessage = '';
  if (scopes.some(s => s.startsWith('read_shopify_payments'))) {
    try {
      const rows = []; let a = null;
      for (let page = 0; ; page++) {
        if (page >= 2000) throw new ConnectorError('Trop de pages de règlements.');
        const d = await shopifyGraphql(cred, token, Q_BALANCE, { after: a, filter: `processed_at:>=${shop.launchDate}` }, opts);
        const bt = d.shopifyPaymentsAccount?.balanceTransactions; if (!bt) break;
        rows.push(...bt.nodes);
        if (!bt.pageInfo.hasNextPage) break;
        if (!bt.pageInfo.endCursor) throw new ConnectorError('Curseur de règlements manquant.');
        a = bt.pageInfo.endCursor;
      }
      applyBalanceFees(orders, rows); payoutFeesAvailable = true;
      feeMessage = `Frais exacts : ${orders.filter(o => o.realFeeSource === 'balance_transactions').length} par règlement, ${orders.filter(o => o.realFeeSource === 'order_transactions').length} par transaction.`;
    } catch (e) { feeMessage = 'Règlements Shopify Payments indisponibles (' + e.message + ') : frais de transaction ou estimation conservés.'; }
  } else feeMessage = 'Permission read_shopify_payments_* non accordée : frais de transaction ou estimation par grille.';
  return { orders, token, scopes, timeZone: info.shop.ianaTimezone, allOrders: scopes.includes('read_all_orders'), payoutFeesAvailable, feeMessage };
}
export async function fetchShopifyPayouts(cred, token, since, opts = {}) {
  const payouts = []; let after = null, balance = [];
  for (let page = 0; ; page++) {
    if (page >= 200) throw new ConnectorError('Trop de pages de versements.');
    const d = await shopifyGraphql(cred, token, Q_PAYOUTS, { after, filter: `issued_at:>=${since}` }, opts);
    const acc = d.shopifyPaymentsAccount;
    if (!acc) throw new ConnectorError('Compte Shopify Payments inaccessible pour les versements.', 'permission');
    balance = (acc.balance || []).map(b => ({ amount: Number(b.amount), currency: b.currencyCode }));
    for (const n of acc.payouts.nodes) {
      if (n.net?.currencyCode && n.net.currencyCode !== 'EUR') continue;
      payouts.push({ id: n.id, date: parisDate(n.issuedAt), issuedAt: n.issuedAt, status: n.status, direction: n.transactionType === 'WITHDRAWAL' ? 'WITHDRAWAL' : 'DEPOSIT', amount: Number(n.net?.amount) || 0 });
    }
    if (!acc.payouts.pageInfo.hasNextPage) break;
    if (!acc.payouts.pageInfo.endCursor) throw new ConnectorError('Curseur de versements manquant.');
    after = acc.payouts.pageInfo.endCursor;
  }
  return { available: true, fetchedAt: new Date().toISOString(), balance, payouts };
}
