// Projection métier sûre pour le connecteur Claude : GET fixes sur le serveur local, même moteur financier.
import { buildDays, summarize, previousPeriod, isIsoDate, daysBetween, todayParis, supplierBreakdown, paymentBreakdown, cents, DEFAULT_SETTINGS } from './calculations.mjs';
import { roasModel } from './roas.mjs';
import { alertsForDay, monthlyEquivalent, nextDue, subscriptionEur } from './subscriptions.mjs';

const BASE = (process.env.COMMERCE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{2,5}$/.test(BASE)) throw new Error('COMMERCE_URL doit pointer sur le serveur local (127.0.0.1).');

export class ToolError extends Error {}
export function makeReader({ fetchImpl = globalThis.fetch, base = BASE, now = () => new Date() } = {}) {
  async function get(path) {
    let res; try { res = await fetchImpl(base + path, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(60000) }); }
    catch { throw new ToolError('Serveur Commerce injoignable : lance « Ouvrir Commerce » sur cet ordinateur.'); }
    const j = await res.json().catch(() => null); if (!res.ok) throw new ToolError(j?.error || `Erreur ${res.status}`); return j;
  }
  const load = async () => { const [state, data] = await Promise.all([get('/api/state'), get('/api/data')]); return { state: { ...state, mode: 'live' }, data }; };
  const r2 = v => (Number.isFinite(v) ? cents(v) : v ?? null);
  function range(a, { needShop = false, state } = {}) {
    const today = todayParis(now()); const start = a.start || today, end = a.end || today;
    if (!isIsoDate(start) || !isIsoDate(end) || start > end || end > today || daysBetween(start, end) > 730) throw new ToolError('Période invalide : dates AAAA-MM-JJ, début ≤ fin ≤ aujourd’hui, 730 jours maximum.');
    const shopId = a.shopId ?? 'all';
    if (shopId !== 'all' && !state.shops.some(s => s.id === shopId)) throw new ToolError('Boutique inconnue : utilise commerce_status pour lister les identifiants.');
    if (needShop && shopId === 'all') throw new ToolError('shopId requis pour ce rapport Meta.');
    return { start, end, shopId, today };
  }
  const compute = (state, data, r) => buildDays({ state, shops: state.shops, orders: data.orders, ads: data.ads, start: r.start, end: r.end, shopId: r.shopId, includeGlobal: r.shopId === 'all', mode: 'live' });
  const totalsOut = t => Object.fromEntries(['orders', 'gross', 'refunds', 'net', 'cogs', 'cogsUnknown', 'units', 'fees', 'feesReal', 'feesEstimated', 'unrecognized', 'metaSpend', 'metaFee', 'manualAds', 'ads', 'subs', 'divers', 'micro', 'costs', 'profit', 'margin', 'roas', 'cpa', 'aov', 'afterProducts', 'metaPerOrder'].map(k => [k === 'micro' ? 'microCharges' : k, r2(t[k])]));
  const note = 'CA et commandes = Shopify (référence). Dépenses = Meta API hors frais + frais Meta calculés + saisies. Bénéfice estimé, pas comptable. Données réelles uniquement, même si l’interface est en Démo.';
  return {
    async commerce_status() {
      const { state, data } = await load(); const s = { ...DEFAULT_SETTINGS, ...state.settings };
      return { interfaceMode: (await get('/api/state')).mode, dataReturned: 'live', shops: state.shops.map(x => ({ id: x.id, name: x.name, launchDate: x.launchDate })), connections: data.connections.map(c => ({ shop: c.shop, provider: c.provider, label: c.label, lastSync: c.lastSync, error: c.error })), microSimulationEnabled: s.microSimulationEnabled, microSimulationRate: s.microSimulationRate, note };
    },
    async commerce_dashboard(a = {}) {
      const { state, data } = await load(); const r = range(a, { state });
      const days = compute(state, data, r), t = summarize(days), p = previousPeriod(r.start, r.end), prev = summarize(compute(state, data, { ...r, ...p }));
      const model = roasModel({ state, orders: data.orders, shops: state.shops, shopId: r.shopId, today: r.today, currentRoas: t.roas, mode: 'live' });
      const s = { ...DEFAULT_SETTINGS, ...state.settings };
      return { period: { start: r.start, end: r.end, shopId: r.shopId }, totals: totalsOut(t), previous: { ...p, totals: totalsOut(prev) }, daily: days.map(d => ({ date: d.date, orders: d.orders, net: r2(d.net), ads: r2(d.ads), cogs: r2(d.cogs), fees: r2(d.fees), microCharges: r2(d.micro), profit: r2(d.profit), roas: r2(d.roas) })), roasThresholds: model.thresholds.map(x => ({ label: x.label, value: r2(x.value), spendMaxPerOrder: r2(x.spendMax), reason: x.reason || null })), roasModel: { P: r2(model.P), C: r2(model.C), F: r2(model.F), A_jour: r2(model.aDay), Q: r2(model.Q), volume: model.volumeSource, mixStart: model.refStart }, microSimulationEnabled: s.microSimulationEnabled, microSimulationRate: s.microSimulationRate, payments: paymentBreakdown(days, state.shops), note };
    },
    async commerce_orders(a = {}) {
      const { state, data } = await load(); const r = range(a, { state });
      const limit = Math.min(200, Math.max(1, Number(a.limit) || 50)), offset = Math.max(0, Number(a.offset) || 0);
      const all = compute(state, data, r).flatMap(d => d.orderList).sort((x, y) => y.date.localeCompare(x.date));
      return { total: all.length, offset, limit, orders: all.slice(offset, offset + limit).map(o => ({ name: o.name, date: o.date, shop: o.shopId, gross: o.gross, refunds: o.refunds, net: r2(o.net), pieces: o.unitsCount, cogs: o.cogs, paymentMethod: o.fee?.method || null, paymentFee: o.fee?.amount ?? null, feeStatus: o.fee?.status || null, sharedCostsShare: r2(o.sharedCosts), microCharges: r2(o.micro), estimatedProfit: r2(o.profit) })), note: 'Aucune identité client n’est importée ni exposée.' };
    },
    async commerce_supplier_breakdown(a = {}) { const { state, data } = await load(); const r = range(a, { state }); return { rows: supplierBreakdown(compute(state, data, r), state.shops) }; },
    async commerce_subscriptions() {
      const { state } = await load(); const today = todayParis(now()); const rate = state.settings.usdEurRate;
      return { subscriptions: state.subs.filter(s => !s.deleted && (s.dataset || 'live') === 'live').map(s => ({ name: s.name, amount: s.amount, currency: s.currency, frequency: s.frequency, monthlyEur: r2(monthlyEquivalent(s, rate)), eur: subscriptionEur(s, rate), next: nextDue(s, today), cancelled: s.cancelled, shop: s.shop })), alertsToday: alertsForDay(state, today, 'live').alerts.map(x => x.text) };
    },
    async commerce_movements() {
      const { data } = await load(); const c = data.cash;
      return { accountLabel: c.accountLabel, balance: c.balance, balanceUpdatedAt: c.balanceUpdatedAt, expectedPayoutsTotal: c.expectedTotal, receivedToday: c.receivedToday, partialAccess: c.partial, expectedPayouts: c.groups.map(g => ({ expectedDate: g.date, total: r2(g.total), items: g.items.map(p => ({ shopifyDate: p.sourceDate, amount: p.amount, bankStatus: p.bankStatus, providerStatus: p.providerStatus })) })), supplierPayments: c.supplier.map(i => ({ orderDate: i.orderDate, plannedDate: i.plannedDate, orders: i.orders, amount: i.amount, confirmed: i.confirmed })), meta: c.meta.map(m => ({ shop: m.shop, spendToday: m.spendToday, fee: m.fee, currentDailyBudget: m.budgetDaily, budgetObservedAt: m.budgetObservedAt, amountDueApi: m.amountDueTotal })), confirmedMovements: c.movements.slice(0, 50).map(m => ({ date: m.date, label: m.label, direction: m.direction, amount: m.amount, alreadyIncluded: m.included })), note: 'Pas de projection de solde : solde pointé + mouvements confirmés + versements connus.' };
    },
    async commerce_settings() {
      const { state } = await load(); const s = { ...DEFAULT_SETTINGS, ...state.settings };
      return { metaLocationRate: s.metaLocationRate, usdEurRate: s.usdEurRate, goal: s.goal, goalType: s.goalType, roasReferenceAov: s.roasReferenceAov, roasOrdersPerDay: s.roasOrdersPerDay, roasReferenceStart: s.roasReferenceStart, microSimulationEnabled: s.microSimulationEnabled, microSimulationRate: s.microSimulationRate, payoutReceiptRule: s.payoutReceiptRule, agentPaymentMode: s.agentPaymentMode, shops: state.shops.map(x => ({ id: x.id, name: x.name, launchDate: x.launchDate, paymentRates: x.paymentRates, excludedTags: x.excludedTags, grids: x.grids })) };
    },
    async commerce_meta_report(a = {}) {
      const { state } = await load(); const r = range(a, { state, needShop: true });
      const rep = await get(`/api/meta-report?shopId=${encodeURIComponent(r.shopId)}&start=${r.start}&end=${r.end}`);
      const ent = e => ({ id: e.id, name: e.name, status: e.status, account: e.accountName, campaignId: e.campaignId, adsetId: e.adsetId, dailyBudget: e.dailyBudget, metrics: e.metrics });
      return { attribution: 'Résultats attribués par Meta (pas des ventes Shopify).', fetchedAt: rep.fetchedAt, stale: !!rep.stale, warnings: rep.warnings, totals: rep.totals, budget: rep.budget, campaigns: rep.campaigns.map(ent), adsets: rep.adsets.map(ent), ads: rep.ads.map(ent) };
    },
    async commerce_meta_daily(a = {}) {
      const { state } = await load(); const r = range(a, { state, needShop: true });
      const level = a.level || 'account'; if (!['account', 'campaign', 'adset', 'ad'].includes(level)) throw new ToolError('Niveau invalide.');
      if (level !== 'account' && !/^\d{1,30}$/.test(String(a.id || ''))) throw new ToolError('Identifiant d’entité numérique requis.');
      return get(`/api/meta-daily?shopId=${encodeURIComponent(r.shopId)}&start=${r.start}&end=${r.end}&level=${level}${level !== 'account' ? '&id=' + a.id : ''}`);
    }
  };
}
const period = { start: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Début AAAA-MM-JJ (défaut : aujourd’hui)' }, end: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Fin AAAA-MM-JJ' }, shopId: { type: 'string', pattern: '^[A-Za-z0-9-]{1,60}$', description: 'Identifiant de boutique ou « all »' } };
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const TOOLS = [
  { name: 'commerce_status', description: 'Boutiques, connexions et état de synchronisation (lecture seule, sans secret).', inputSchema: obj() },
  { name: 'commerce_dashboard', description: 'Totaux CA/dépenses/bénéfice/ROAS d’une période, période précédente, détail par jour et seuils ROAS.', inputSchema: obj(period) },
  { name: 'commerce_orders', description: 'Commandes retenues avec coût produit, frais et bénéfice estimé (aucune donnée client).', inputSchema: obj({ ...period, limit: { type: 'integer', minimum: 1, maximum: 200 }, offset: { type: 'integer', minimum: 0, maximum: 100000 } }) },
  { name: 'commerce_supplier_breakdown', description: 'Vérification fournisseur : commandes × pièces × tarif colis par grille.', inputSchema: obj(period) },
  { name: 'commerce_subscriptions', description: 'Abonnements réels, équivalent mensuel, prochaines échéances et alertes du jour.', inputSchema: obj() },
  { name: 'commerce_movements', description: 'Trésorerie : solde pointé, versements attendus, paiements confirmés, Meta (budget/encours).', inputSchema: obj() },
  { name: 'commerce_settings', description: 'Réglages non secrets : taux, grilles fournisseur, objectifs, simulation micro.', inputSchema: obj() },
  { name: 'commerce_meta_report', description: 'Campagnes, ensembles et publicités Meta d’une boutique (métriques attribuées Meta).', inputSchema: obj(period, ['shopId']) },
  { name: 'commerce_meta_daily', description: 'Série quotidienne Meta d’un compte ou d’une entité.', inputSchema: obj({ ...period, level: { type: 'string', enum: ['account', 'campaign', 'adset', 'ad'] }, id: { type: 'string', pattern: '^\\d{1,30}$' } }, ['shopId']) }
];
export function validateArgs(tool, args) {
  const schema = TOOLS.find(t => t.name === tool)?.inputSchema; if (!schema) throw new ToolError('Outil inconnu.');
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new ToolError('Arguments invalides.');
  for (const [k, v] of Object.entries(args)) {
    const p = schema.properties[k]; if (!p) throw new ToolError(`Paramètre non autorisé : ${k}.`);
    if (p.type === 'string' && (typeof v !== 'string' || (p.pattern && !new RegExp(p.pattern).test(v)) || (p.enum && !p.enum.includes(v)))) throw new ToolError(`Paramètre ${k} invalide.`);
    if (p.type === 'integer' && (!Number.isInteger(v) || v < p.minimum || v > p.maximum)) throw new ToolError(`Paramètre ${k} invalide.`);
  }
  for (const k of schema.required || []) if (args[k] === undefined) throw new ToolError(`Paramètre ${k} requis.`);
  return args;
}
