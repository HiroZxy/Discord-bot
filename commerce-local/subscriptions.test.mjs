import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionDayCost, subscriptionEur, nextDue, alertsForDay, weekPreview, monthlyTotal } from './subscriptions.mjs';
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const sub = (o = {}) => ({ id: 'x', name: 'Outil fictif', amount: 28, currency: 'EUR', frequency: 'monthly', start: '2026-01-01', next: '2026-01-31', billingDay: 31, shop: 'Global', cancelled: null, dataset: 'live', ...o });

test('8. prorata février, mois de 31 jours, annuel bissextile, début et résiliation, USD', () => {
  near(subscriptionDayCost(sub(), '2026-02-10', 1), 1);
  near(subscriptionDayCost(sub({ amount: 31 }), '2026-03-10', 1), 1);
  near(subscriptionDayCost(sub({ frequency: 'annual', amount: 366 }), '2028-05-01', 1), 1);
  near(subscriptionDayCost(sub({ frequency: 'annual', amount: 365 }), '2027-05-01', 1), 1);
  assert.equal(subscriptionDayCost(sub({ start: '2026-03-05' }), '2026-03-04', 1), 0);
  assert.equal(subscriptionDayCost(sub({ cancelled: '2026-03-05' }), '2026-03-05', 1), 0);
  assert.equal(subscriptionEur(sub({ currency: 'USD', amount: 18 }), 0.89), 16.02);
});
test('17. échéance 31 → dernier février → 31 mars ; annuel 29 février', () => {
  const s = sub();
  assert.equal(nextDue(s, '2026-02-01'), '2026-02-28'); assert.equal(nextDue(s, '2026-03-01'), '2026-03-31');
  const a = sub({ frequency: 'annual', next: '2024-02-29', start: '2024-01-01', billingDay: 29, annualMonth: 2 });
  assert.equal(nextDue(a, '2026-12-01'), '2027-02-28'); assert.equal(nextDue(a, '2027-03-01'), '2028-02-29');
  assert.equal(nextDue(sub({ cancelled: '2026-02-20' }), '2026-02-01'), null);
  assert.equal(nextDue(sub({ deleted: true }), '2026-02-01'), null);
});
test('18. alertes J-3..J0, total futur distinct, solde inconnu ≠ 0, manque, rappel 72 h', () => {
  const st = { settings: { usdEurRate: 1, availableBalance: null }, subs: [sub({ id: 'a', name: 'A', billingDay: 31, amount: 10 }), sub({ id: 'b', name: 'B', billingDay: 1, next: '2026-01-01', amount: 50 }), sub({ id: 'c', name: 'C', billingDay: 29, next: '2026-01-29', amount: 5 })] };
  const r = alertsForDay(st, '2026-01-29');
  assert.deepEqual(r.alerts.map(a => [a.name, a.days]), [['C', 0], ['A', 2], ['B', 3]]);
  assert.equal(r.totalUpcoming, 60); assert.equal(r.totalToday, 5); assert.equal(r.missing, null); assert.match(r.balanceMessage, /Solde à renseigner/);
  const r2 = alertsForDay({ ...st, settings: { usdEurRate: 1, availableBalance: 20, balanceUpdatedAt: '2026-01-20T08:00:00Z' } }, '2026-01-29');
  assert.equal(r2.missing, 40); assert.match(r2.alerts[1].text, /il manque 40,00 €/); assert.match(r2.alerts[1].text, /Pense à mettre à jour ton solde/);
  assert.match(r.alerts[0].text, /^Prélevé aujourd'hui : C – 5,00 €/);
  assert.equal(alertsForDay({ ...st, subs: st.subs.map(s => ({ ...s, cancelled: '2026-01-01' })) }, '2026-01-29').alerts.length, 0, 'résiliation exclut les rappels');
});
test('semaine : d’aujourd’hui à dimanche ; total mensuel', () => {
  const st = { settings: { usdEurRate: 1 }, subs: [sub({ billingDay: 1, next: '2026-02-01' })] };
  const w = weekPreview(st, '2026-01-26'); // lundi
  assert.ok(w.every(x => x.date >= '2026-01-26' && x.date <= '2026-02-01'));
  assert.ok(w.length >= 1);
  assert.equal(monthlyTotal([sub({ amount: 10 }), sub({ id: 'y', amount: 120, frequency: 'annual' })], 'live', '2026-02-01', 1), 20);
});
