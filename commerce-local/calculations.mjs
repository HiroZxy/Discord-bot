// Fonctions pures partagées navigateur / serveur / connecteur Claude. Aucune donnée commerciale ici.
import { paymentFee, paymentSummary, PAYMENT_LABELS } from './payments.mjs';
import { subscriptionDayCost, subscriptionEur } from './subscriptions.mjs';

export const cents = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const EXPENSE_CATEGORIES = ['Pub', 'UGC & création', 'Formation', 'Échantillons', 'Frais bancaires', 'Facture fournisseur', 'Autre'];
export const RECEIPT_SOURCES = ['Versement Shopify', 'Versement PayPal', 'Autre encaissement'];
export const DEFAULT_SETTINGS = {
  paymentRate: 1.5, goal: null, goalType: 'ca', metaLocationRate: 3, usdEurRate: 0.92, availableBalance: null,
  cashTrackingStart: null, bankAccountLabel: 'Mon compte', payoutReceiptRule: 'manual', payoutReceiptOffset: 1,
  payoutClosedDates: [], payoutReceiptDates: {}, metaCash: {}, roasReferenceAov: null, roasReferenceStart: null,
  roasOrdersPerDay: null, microSimulationEnabled: false, microSimulationRate: 12, agentPaymentMode: 'grouped'
};

// ---------- Dates (Europe/Paris, dates métier manipulées à midi UTC) ----------
const parisFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
export const parisDate = instant => parisFmt.format(new Date(instant));
export const todayParis = (now = new Date()) => parisDate(now);
export function parisHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
}
const noon = d => new Date(d + 'T12:00:00Z');
export const isIsoDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(noon(d).getTime()) && noon(d).toISOString().slice(0, 10) === d;
export function addDays(d, n) { const x = noon(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
export const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / 86400000);
export function enumerateDays(start, end) { const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d); return out; }
export const daysInMonth = d => { const x = noon(d.slice(0, 7) + '-01'); x.setUTCMonth(x.getUTCMonth() + 1, 0); return x.getUTCDate(); };
export const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const weekday = d => noon(d).getUTCDay(); // 0 dimanche
export function formatDateFr(d, short = false) {
  return new Intl.DateTimeFormat('fr-FR', short ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(noon(d));
}
export function relativeDateLabel(d, today = todayParis(), short = false) {
  if (!d) return '—';
  if (d === today) return 'Aujourd’hui';
  if (d === addDays(today, -1)) return 'Hier';
  if (d === addDays(today, -2)) return 'Avant-hier';
  return formatDateFr(d, short);
}
export function periodRange(key, today = todayParis(), custom = {}) {
  switch (key) {
    case 'today': return { start: today, end: today, label: 'Aujourd’hui' };
    case 'yesterday': return { start: addDays(today, -1), end: addDays(today, -1), label: 'Hier' };
    case 'before': return { start: addDays(today, -2), end: addDays(today, -2), label: 'Avant-hier' };
    case '7d': return { start: addDays(today, -6), end: today, label: '7 derniers jours' };
    case '10d': return { start: addDays(today, -9), end: today, label: '10 derniers jours' };
    case '15d': return { start: addDays(today, -14), end: today, label: '15 derniers jours' };
    case '30d': return { start: addDays(today, -29), end: today, label: '30 derniers jours' };
    case 'month': return { start: today.slice(0, 8) + '01', end: today, label: 'Ce mois' };
    case 'lastMonth': { const end = addDays(today.slice(0, 8) + '01', -1); return { start: end.slice(0, 8) + '01', end, label: 'Mois dernier' }; }
    case 'custom': if (isIsoDate(custom.start) && isIsoDate(custom.end)) return { start: custom.start, end: custom.end, label: custom.start === custom.end ? relativeDateLabel(custom.start, today) : `${formatDateFr(custom.start, true)} – ${formatDateFr(custom.end, true)}` };
    // fallthrough
    default: return { start: addDays(today, -6), end: today, label: '7 derniers jours' };
  }
}
export function previousPeriod(start, end) { const n = daysBetween(start, end) + 1; return { start: addDays(start, -n), end: addDays(start, -1) }; }

// ---------- Unités et coûts produit ----------
// Article offert sans expédition (ex. guide PDF en cadeau) : 0 € et requiresShipping=false.
// Il ne représente aucune pièce physique, sauf si la boutique le déclare explicitement.
export function isFreeDigitalLine(line) {
  return line?.requiresShipping === false && Number.isFinite(line.unitPrice) && line.unitPrice === 0;
}
export function orderUnits(order, shop = {}) {
  if (!(order.lines || []).length && Number.isInteger(order.units)) return order.units;
  const map = shop.unitsByTitle;
  const ignored = new Set(shop.ignoredProductTitles || []);
  let total = 0;
  for (const line of order.lines || []) {
    if (ignored.has(line.title)) continue;
    if (isFreeDigitalLine(line) && !(map && line.title in map)) continue;
    if (map && Object.keys(map).length) {
      if (!(line.title in map)) return null;
      total += (Number(line.quantity) || 0) * map[line.title];
    } else total += Number(line.quantity) || 0;
  }
  return total;
}
export function gridFor(shop, date) {
  const grids = (shop?.grids || []).filter(g => !g.pending && g.effective <= date).sort((a, b) => a.effective < b.effective ? 1 : -1);
  return grids[0] || null;
}
export function gridCost(grid, n) {
  if (n === 0) return 0;
  if (!grid || !Number.isInteger(n) || n < 0) return null;
  const p = grid.prices || [];
  if (n <= p.length) return Number.isFinite(p[n - 1]) ? cents(p[n - 1]) : null;
  const last = p[p.length - 1];
  if (!Number.isFinite(last) || !Number.isFinite(grid.extra)) return null;
  return cents(last + (n - p.length) * grid.extra);
}
export function orderCogs(order, shop) {
  if (Number.isFinite(order.cogsOverride)) return cents(order.cogsOverride);
  const n = orderUnits(order, shop);
  if (n === null) return null;
  if (n === 0) return 0;
  return gridCost(gridFor(shop, order.date), n);
}
export function isOrderExcludedByTitles(order, shop) {
  const ignored = new Set(shop?.ignoredProductTitles || []);
  const map = shop?.unitsByTitle || {};
  const lines = order.lines || [];
  if (!lines.length) return false;
  return lines.every(l => ignored.has(l.title) || map[l.title] === 0);
}
export function retainedOrders(orders, shops, { shopIds, start, end }) {
  const byId = new Map(shops.map(s => [s.id, s]));
  return orders.filter(o => {
    const shop = byId.get(o.shopId);
    if (!shop || (shopIds && !shopIds.includes(o.shopId))) return false;
    if (!o.paid || o.test || o.excluded) return false;
    if ((o.tags || []).some(t => (shop.excludedTags || []).includes(t))) return false;
    if (shop.launchDate && o.date < shop.launchDate) return false;
    if (isOrderExcludedByTitles(o, shop)) return false;
    return (!start || o.date >= start) && (!end || o.date <= end);
  });
}

// ---------- Agrégation journalière ----------
function expenseApplies(e, { shopIds, includeGlobal, mode }) {
  if (e.deleted || (e.dataset || 'live') !== mode) return false;
  if (e.shop === 'Global') return includeGlobal;
  return !shopIds || shopIds.includes(e.shop);
}
export function buildDays(ctx) {
  const { state, orders = [], ads = [], start, end, mode = state.mode } = ctx;
  const shops = ctx.shops || state.shops;
  const s = { ...DEFAULT_SETTINGS, ...state.settings };
  const shopIds = ctx.shopId && ctx.shopId !== 'all' ? [ctx.shopId] : shops.map(x => x.id);
  const includeGlobal = ctx.shopId && ctx.shopId !== 'all' ? !!ctx.includeGlobal : true;
  const u = s.microSimulationEnabled ? (Number(s.microSimulationRate) || 0) / 100 : 0;
  const t = (Number(s.metaLocationRate) || 0) / 100;
  const byShop = new Map(shops.map(x => [x.id, x]));
  const retained = retainedOrders(orders, shops, { shopIds, start, end });
  const days = new Map(enumerateDays(start, end).map(d => [d, {
    date: d, orders: 0, gross: 0, refunds: 0, net: 0, fees: 0, feesEstimated: 0, feesReal: 0, unrecognized: 0,
    cogs: 0, cogsUnknown: 0, units: 0, unitsUnknown: 0, metaSpend: 0, metaFee: 0, manualAds: 0, divers: 0, subs: 0, micro: 0,
    orderList: []
  }]));
  for (const o of retained) {
    const day = days.get(o.date); if (!day) continue;
    const shop = byShop.get(o.shopId);
    let fee; try { fee = paymentFee(o, shop); } catch { fee = null; }
    const cogs = orderCogs(o, shop), units = orderUnits(o, shop);
    day.orders++; day.gross += o.gross; day.refunds += o.refunds;
    if (fee) { day.fees += fee.amount; fee.status === 'real' ? day.feesReal++ : day.feesEstimated++; if (!fee.recognized) day.unrecognized++; }
    if (cogs === null) day.cogsUnknown++; else day.cogs += cogs;
    if (units === null) day.unitsUnknown++; else day.units += units;
    day.orderList.push({ ...o, fee, cogs, unitsCount: units });
  }
  for (const a of ads) {
    if (!shopIds.includes(a.shopId)) continue;
    const day = days.get(a.date); if (day) day.metaSpend += Number(a.spend) || 0;
  }
  for (const e of state.expenses || []) {
    if (!expenseApplies(e, { shopIds, includeGlobal, mode })) continue;
    const day = days.get(e.date); if (!day) continue;
    if (e.category === 'Pub') day.manualAds += e.amount;
    else if (e.category !== 'Facture fournisseur') day.divers += e.amount;
  }
  const subs = (state.subs || []).filter(x => expenseApplies(x, { shopIds, includeGlobal, mode }));
  for (const day of days.values()) {
    day.subs = subs.reduce((sum, sub) => sum + subscriptionDayCost(sub, day.date, s.usdEurRate), 0);
    day.net = day.gross - day.refunds;
    day.metaFee = cents(day.metaSpend * t);
    day.ads = day.metaSpend + day.metaFee + day.manualAds;
    day.micro = day.net * u;
    day.other = day.fees + day.subs + day.divers + day.micro;
    day.costs = day.cogs + day.ads + day.other;
    day.profit = day.net - day.costs;
    day.spendBase = day.metaSpend + day.manualAds;
    day.roas = day.spendBase > 0 ? day.net / day.spendBase : null;
    day.margin = day.net > 0 ? day.profit / day.net * 100 : null;
    day.aov = day.orders ? day.net / day.orders : null;
    day.cpa = day.orders ? day.ads / day.orders : null;
    day.complete = day.cogsUnknown === 0;
    const shared = day.ads + day.subs + day.divers;
    for (const o of day.orderList) {
      const net = o.gross - o.refunds;
      o.net = net;
      o.profit = o.cogs === null || !o.fee || day.cogsUnknown ? null : net - o.cogs - o.fee.amount - net * u - shared / day.orders;
      o.sharedCosts = shared / day.orders;
      o.micro = net * u;
    }
  }
  return [...days.values()];
}
export function summarize(days) {
  const sum = k => days.reduce((s, d) => s + (d[k] || 0), 0);
  const keys = ['orders', 'gross', 'refunds', 'net', 'fees', 'feesReal', 'feesEstimated', 'unrecognized', 'cogs', 'cogsUnknown', 'units', 'unitsUnknown', 'metaSpend', 'metaFee', 'manualAds', 'ads', 'divers', 'subs', 'micro', 'other', 'costs', 'profit', 'spendBase'];
  const t = Object.fromEntries(keys.map(k => [k, sum(k)]));
  t.margin = t.net > 0 ? t.profit / t.net * 100 : 0;
  t.roas = t.spendBase > 0 ? t.net / t.spendBase : null;
  t.cpa = t.orders ? t.ads / t.orders : null;
  t.aov = t.orders ? t.net / t.orders : 0;
  t.afterProducts = t.net - t.cogs - t.fees;
  t.metaPerOrder = t.orders ? (t.metaSpend + t.metaFee) / t.orders : null;
  t.subsOther = t.subs + t.divers + t.micro;
  t.days = days.length;
  const max = days.reduce((m, d) => (m === null || d.net > m.net ? d : m), null);
  t.maxDay = max ? max.date : null;
  return t;
}
export const pctDelta = (cur, prev) => (Number.isFinite(cur) && Number.isFinite(prev) && prev !== 0 ? (cur - prev) / Math.abs(prev) * 100 : null);
export function paymentBreakdown(days, shops) {
  const orders = days.flatMap(d => d.orderList);
  try { return paymentSummary(orders, shops); } catch { return Object.keys(PAYMENT_LABELS).map(method => ({ method, count: 0, gross: 0, fees: 0, real: 0, estimated: 0, unrecognized: 0, effectiveRate: null })); }
}
export function supplierBreakdown(days, shops) {
  const groups = new Map(); const byId = new Map(shops.map(s => [s.id, s]));
  for (const o of days.flatMap(d => d.orderList)) {
    const shop = byId.get(o.shopId); const g = gridFor(shop, o.date);
    const key = [o.shopId, g?.effective || '—', o.unitsCount ?? '?', o.cogs ?? '?'].join('|');
    const row = groups.get(key) || { shopId: o.shopId, shopName: shop?.name, effective: g?.effective || null, pieces: o.unitsCount, price: o.cogs, orders: 0 };
    row.orders++; groups.set(key, row);
  }
  return [...groups.values()].map(r => ({ ...r, totalPieces: Number.isInteger(r.pieces) ? r.pieces * r.orders : null, total: Number.isFinite(r.price) ? cents(r.price * r.orders) : null }))
    .sort((a, b) => (a.pieces ?? 99) - (b.pieces ?? 99));
}
export function completeness({ days, connections = [], mode }) {
  const t = summarize(days); const reasons = [];
  if (mode === 'live') {
    if (!connections.some(c => c.provider === 'shopify')) reasons.push('Shopify n’est pas connecté');
    if (!connections.some(c => c.provider === 'meta')) reasons.push('aucun compte Meta connecté');
    for (const c of connections) if (c.error) reasons.push(`${c.label} en erreur`);
  }
  if (t.cogsUnknown) reasons.push(`${t.cogsUnknown} commande(s) avec coût produit à renseigner`);
  if (t.unrecognized) reasons.push(`${t.unrecognized} moyen(s) de paiement non reconnu(s) · taux carte`);
  if (t.feesEstimated) reasons.push(`${t.feesEstimated} frais de paiement estimés`);
  return reasons;
}
export function csvEscape(v) { const s = v === null || v === undefined ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
export const frNumber = v => (v === null || v === undefined || !Number.isFinite(v) ? '' : String(cents(v)).replace('.', ','));
export function dayCsv(days, settings = {}) {
  const micro = !!settings.microSimulationEnabled;
  const head = ['Date', 'Commandes', 'CA net', 'Spend Meta API', 'Frais Meta', 'Publicité manuelle', 'Publicité', 'Coût produit', 'Frais de paiement', 'Abonnements', 'Divers', ...(micro ? [`Charges micro simulées (${settings.microSimulationRate} %)`] : []), 'Bénéfice estimé', 'ROAS'];
  const rows = days.map(d => [d.date, d.orders, frNumber(d.net), frNumber(d.metaSpend), frNumber(d.metaFee), frNumber(d.manualAds), frNumber(d.ads), frNumber(d.cogs), frNumber(d.fees), frNumber(d.subs), frNumber(d.divers), ...(micro ? [frNumber(d.micro)] : []), frNumber(d.profit), d.roas === null ? '' : String(Math.round(d.roas * 100) / 100).replace('.', ',')]);
  return [head, ...rows].map(r => r.map(csvEscape).join(';')).join('\n');
}
export { subscriptionEur };
