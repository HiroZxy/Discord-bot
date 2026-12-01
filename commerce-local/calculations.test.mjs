// Tests sur données fictives uniquement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gridCost, orderCogs, orderUnits, buildDays, summarize, parisDate, relativeDateLabel, periodRange, previousPeriod, dayCsv, retainedOrders } from './calculations.mjs';
import { DEFAULT_PAYMENT_RATES } from './payments.mjs';
import { roasModel } from './roas.mjs';

const near = (a, b, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const G = { effective: '2026-01-01', prices: [4.1, 6.3, 8.5, 10.7], extra: 1.9 };
const shop = (over = {}) => ({ id: 'fx-1', name: 'Boutique test', launchDate: '2026-01-01', paymentRates: structuredClone(DEFAULT_PAYMENT_RATES), excludedTags: ['interne'], ignoredProductTitles: [], unitsByTitle: { 'Article X': 1, 'Lot x2': 2, 'Lot x4': 4, 'Service': 0 }, grids: [G], ...over });
const order = (o = {}) => ({ shopId: 'fx-1', id: 'o' + Math.random(), name: '#T1', date: '2026-03-10', gross: 42, refunds: 0, paid: true, test: false, excluded: false, tags: [], lines: [{ quantity: 1, title: 'Article X' }], payments: [{ id: 't1', gateway: 'shopify_payments', paymentDetails: { __typename: 'CardPaymentDetails', company: 'Visa' } }], realFees: null, ...o });
const state = (over = {}) => ({ mode: 'live', shops: [shop()], expenses: [], receipts: [], subs: [], settings: { metaLocationRate: 3, usdEurRate: 0.92, microSimulationEnabled: false, microSimulationRate: 12 }, ...over });

test('1. grille fictive par nombre de pièces', () => {
  assert.equal(gridCost(G, 1), 4.1); assert.equal(gridCost(G, 2), 6.3); assert.equal(gridCost(G, 6), 14.5);
  assert.equal(gridCost(G, 0), 0); assert.equal(gridCost({ prices: [4.1, null], extra: 1 }, 2), null);
  assert.equal(orderCogs(order({ date: '2025-12-31' }), shop()), null, 'avant la date d’effet');
});
test('2. grilles datées, lots, service, titre inconnu, exclusions', () => {
  const s = shop({ grids: [G, { effective: '2026-03-01', prices: [5, 7, 9, 11], extra: 2 }] });
  assert.equal(orderCogs(order({ date: '2026-02-15' }), s), 4.1);
  assert.equal(orderCogs(order({ date: '2026-03-02' }), s), 5);
  assert.equal(orderUnits(order({ lines: [{ quantity: 1, title: 'Lot x2' }] }), s), 2);
  assert.equal(orderUnits(order({ lines: [{ quantity: 1, title: 'Lot x4' }] }), s), 4);
  assert.equal(orderUnits(order({ lines: [{ quantity: 2, title: 'Lot x4' }] }), s), 8);
  assert.equal(orderCogs(order({ lines: [{ quantity: 1, title: 'Service' }] }), s), 0);
  assert.equal(orderCogs(order({ lines: [{ quantity: 1, title: 'Inconnu' }] }), s), null);
  assert.equal(orderUnits(order({ lines: [{ quantity: 1, title: 'Article X' }, { quantity: 1, title: 'Service' }] }), s), 1, 'commande mixte');
  const shops = [s];
  assert.equal(retainedOrders([order({ tags: ['interne'] })], shops, {}).length, 0);
  assert.equal(retainedOrders([order({ lines: [{ quantity: 1, title: 'Service' }] })], shops, {}).length, 0, 'service seul exclu');
  assert.equal(retainedOrders([order({ test: true })], shops, {}).length, 0);
});
test('4. remboursement intégral : CA 0, frais conservés, pas de déduction fiscale', () => {
  const d = buildDays({ state: state(), orders: [order({ refunds: 42 })], ads: [], start: '2026-03-10', end: '2026-03-10' })[0];
  assert.equal(d.net, 0); near(d.fees, 0.88); assert.equal(d.cogs, 4.1); assert.equal(d.micro, 0);
});
test('6. journée fictive complète', () => {
  const st = state({ expenses: [{ id: 'e1', amount: 8, category: 'Pub', date: '2026-03-10', shop: 'fx-1', dataset: 'live' }, { id: 'e2', amount: 5, category: 'Autre', date: '2026-03-10', shop: 'fx-1', dataset: 'live' }, { id: 'e3', amount: 300, category: 'Facture fournisseur', date: '2026-03-10', shop: 'fx-1', dataset: 'live' }], subs: [{ id: 's', name: 'Abo', amount: 31, currency: 'EUR', frequency: 'monthly', start: '2026-01-01', next: '2026-03-01', billingDay: 1, shop: 'fx-1', cancelled: null, dataset: 'live' }] });
  const orders = [order({ gross: 100, cogsOverride: 18, realFees: 2 }), order({ gross: 110, cogsOverride: 20, realFees: 2 })];
  const d = buildDays({ state: st, orders, ads: [{ shopId: 'fx-1', date: '2026-03-10', spend: 60 }], start: '2026-03-10', end: '2026-03-10' })[0];
  assert.equal(d.net, 210); assert.equal(d.cogs, 38); near(d.metaFee, 1.8); near(d.ads, 69.8); near(d.subs, 1); near(d.costs, 117.8); near(d.profit, 92.2);
});
test('7. jour sans commande : profit négatif, ROAS/CPA non définis, pas de surcharge sans pub', () => {
  const st = state({ expenses: [{ id: 'e', amount: 10, category: 'Autre', date: '2026-03-11', shop: 'fx-1', dataset: 'live' }] });
  const d = buildDays({ state: st, orders: [], ads: [], start: '2026-03-11', end: '2026-03-11' })[0];
  assert.equal(d.profit, -10); assert.equal(d.roas, null); assert.equal(d.cpa, null); assert.equal(d.metaFee, 0);
});
test('9. panier moyen pondéré', () => {
  const t = summarize(buildDays({ state: state(), orders: [42, 42, 42, 48].map(g => order({ gross: g })), ads: [], start: '2026-03-10', end: '2026-03-10' }));
  assert.equal(t.aov, 43.5);
});
test('10. somme des bénéfices par commande = bénéfice du jour', () => {
  const st = state({ expenses: [{ id: 'e', amount: 7, category: 'Autre', date: '2026-03-10', shop: 'fx-1', dataset: 'live' }] });
  const d = buildDays({ state: st, orders: [order({ gross: 42 }), order({ gross: 64, lines: [{ quantity: 1, title: 'Lot x2' }] }), order({ gross: 30, refunds: 10 })], ads: [{ shopId: 'fx-1', date: '2026-03-10', spend: 25 }], start: '2026-03-10', end: '2026-03-10' })[0];
  near(d.orderList.reduce((s, o) => s + o.profit, 0), d.profit, 1e-9);
});
test('11. dates Paris hiver/été, minuit, libellés relatifs, période précédente', () => {
  assert.equal(parisDate('2026-01-15T23:30:00Z'), '2026-01-16'); // UTC+1
  assert.equal(parisDate('2026-07-15T21:59:00Z'), '2026-07-15'); assert.equal(parisDate('2026-07-15T22:01:00Z'), '2026-07-16'); // UTC+2
  assert.equal(relativeDateLabel('2026-02-28', '2026-03-01'), 'Hier'); assert.equal(relativeDateLabel('2026-02-27', '2026-03-01'), 'Avant-hier');
  assert.deepEqual(previousPeriod('2026-03-08', '2026-03-14'), { start: '2026-03-01', end: '2026-03-07' });
  assert.deepEqual(periodRange('lastMonth', '2026-03-10'), { start: '2026-02-01', end: '2026-02-28', label: 'Mois dernier' });
});
test('12. les achats Meta ne changent ni CA ni commandes', () => {
  const t1 = summarize(buildDays({ state: state(), orders: [order()], ads: [{ shopId: 'fx-1', date: '2026-03-10', spend: 10, purchases: 3 }], start: '2026-03-10', end: '2026-03-10' }));
  const t2 = summarize(buildDays({ state: state(), orders: [order()], ads: [{ shopId: 'fx-1', date: '2026-03-10', spend: 10, purchases: 90 }], start: '2026-03-10', end: '2026-03-10' }));
  assert.equal(t1.net, t2.net); assert.equal(t1.orders, t2.orders);
});
test('5.8.b-1 deux comptes Meta : spend cumulé, CA importé une fois, surcharge sur le total', () => {
  const ads = [{ shopId: 'fx-1', accountId: 'A', date: '2026-03-10', spend: 100 }, { shopId: 'fx-1', accountId: 'B', date: '2026-03-10', spend: 20 }];
  const d = buildDays({ state: state(), orders: [order()], ads, start: '2026-03-10', end: '2026-03-10' })[0];
  assert.equal(d.metaSpend, 120); near(d.metaFee, 3.6); assert.equal(d.net, 42);
});
test('5.10 simulation micro : 12 %, 8 %, remboursement, désactivation, ROAS inchangé', () => {
  const mk = (enabled, rate, refunds = 0) => summarize(buildDays({ state: state({ settings: { metaLocationRate: 3, usdEurRate: 0.92, microSimulationEnabled: enabled, microSimulationRate: rate } }), orders: [order({ gross: 1000, refunds, cogsOverride: 100, realFees: 0 })], ads: [{ shopId: 'fx-1', date: '2026-03-10', spend: 200 }], start: '2026-03-10', end: '2026-03-10' }));
  const off = mk(false, 12), on = mk(true, 12);
  near(on.micro, 120); near(off.profit - on.profit, 120); near(off.margin - on.margin, 12); assert.equal(on.roas, off.roas); assert.equal(on.net, off.net);
  near(mk(true, 8).micro, 80); near(mk(true, 12, 100).micro, 108); assert.equal(mk(false, 12).micro, 0);
  const z = summarize(buildDays({ state: state({ settings: { metaLocationRate: 3, usdEurRate: 0.92, microSimulationEnabled: true, microSimulationRate: 12 } }), orders: [], ads: [], start: '2026-03-10', end: '2026-03-10' }));
  assert.equal(z.micro, 0);
});
test('fixture vide : aucun NaN ni Infinity', () => {
  const st = state({ shops: [shop({ grids: [] })] });
  const t = summarize(buildDays({ state: st, orders: [], ads: [], start: '2026-03-01', end: '2026-03-31' }));
  for (const [k, v] of Object.entries(t)) if (typeof v === 'number') assert.ok(Number.isFinite(v), k);
  const m = roasModel({ state: st, orders: [], today: '2026-03-31' });
  assert.equal(m.thresholds[0].value, null); assert.ok(m.reason);
});
test('22. export CSV : point-virgule, colonne micro distincte, aucun secret', () => {
  const days = buildDays({ state: state({ settings: { metaLocationRate: 3, usdEurRate: 0.92, microSimulationEnabled: true, microSimulationRate: 12 } }), orders: [order()], ads: [], start: '2026-03-10', end: '2026-03-10' });
  const csv = dayCsv(days, { microSimulationEnabled: true, microSimulationRate: 12 });
  assert.match(csv.split('\n')[0], /Charges micro simulées \(12 %\)/); assert.ok(csv.includes(';')); assert.match(csv, /42/); assert.doesNotMatch(csv, /token|secret/i);
});
test('5.8.a ROAS : chaque seuil reconstitue la marge cible ; volume fixe ; seuil inconnu sans coût', () => {
  const orders = Array.from({ length: 20 }, (_, i) => order({ id: 'r' + i, date: '2026-03-' + String(1 + (i % 10)).padStart(2, '0'), gross: 50 }));
  const st = state({ settings: { metaLocationRate: 3, usdEurRate: 0.92, microSimulationEnabled: true, microSimulationRate: 12, roasReferenceStart: '2026-03-01' }, subs: [{ id: 's', name: 'Abo', amount: 31, currency: 'EUR', frequency: 'monthly', start: '2026-01-01', next: '2026-03-01', billingDay: 1, shop: 'Global', cancelled: null, dataset: 'live' }] });
  const m = roasModel({ state: st, orders, today: '2026-03-10' });
  assert.equal(m.N, 20); near(m.Q, 2); assert.equal(m.P, 50); assert.equal(m.C, 4.1);
  for (const x of m.thresholds) {
    const spend = m.P / x.value; const profit = m.P - m.C - m.F - m.aOrder - spend * (1 + m.t) - m.P * m.u;
    near(profit / m.P, x.m, 1e-9);
  }
  const fixed = roasModel({ state: { ...st, settings: { ...st.settings, roasOrdersPerDay: 12 } }, orders, today: '2026-03-10' });
  near(fixed.aOrder, fixed.aDay / 12, 1e-12); assert.equal(fixed.volumeSource, 'base fixée');
  const s2 = state({ shops: [shop({ grids: [{ effective: '2026-01-01', prices: [4.1], extra: null }] })] });
  assert.equal(roasModel({ state: s2, orders: [order({ lines: [{ quantity: 3, title: 'Article X' }] })], today: '2026-03-10' }).thresholds[0].value, null);
});

test('cadeau numérique à 0 € sans expédition : 0 pièce, coût connu', () => {
  const s = shop();
  const gift = { quantity: 1, title: 'Guida in omaggio', requiresShipping: false, unitPrice: 0 };
  const o = order({ lines: [{ quantity: 1, title: 'Lot x2' }, gift] });
  assert.equal(orderUnits(o, s), 2);
  assert.equal(orderCogs(o, s), 6.3);
  // Payant ou expédié : reste inconnu tant qu'il n'est pas déclaré.
  assert.equal(orderCogs(order({ lines: [{ ...gift, unitPrice: 9.9 }] }), s), null);
  assert.equal(orderCogs(order({ lines: [{ ...gift, requiresShipping: true }] }), s), null);
  assert.equal(orderCogs(order({ lines: [{ quantity: 1, title: 'Guida in omaggio' }] }), s), null, 'ancienne synchro sans champs');
  // Une déclaration explicite reste prioritaire.
  assert.equal(orderUnits(order({ lines: [{ ...gift }] }), shop({ unitsByTitle: { ...s.unitsByTitle, 'Guida in omaggio': 1 } })), 1);
});
