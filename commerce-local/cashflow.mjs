// Trésorerie : pointage manuel, versements attendus, confirmations idempotentes. Aucune projection inventée.
import { cents, todayParis, addDays, isIsoDate, retainedOrders, orderCogs, DEFAULT_SETTINGS } from './calculations.mjs';
import { buildPayoutCalendar } from './payout-calendar.mjs';
import { nextDue, activeSubs, subscriptionEur } from './subscriptions.mjs';

export const KINDS = { supplier: 'Paiement agent', payout: 'Versement Shopify', subscription: 'Abonnement', meta: 'Prélèvement Meta', other_out: 'Autre dépense business', personal: 'Dépense personnelle', other_in: 'Autre versement' };
const DIRECTION = { supplier: 'out', payout: 'in', subscription: 'out', meta: 'out', other_out: 'out', personal: 'out', other_in: 'in' };

export function supplierItems(state, orders, today) {
  const s = { ...DEFAULT_SETTINGS, ...state.settings };
  if (s.agentPaymentMode !== 'daily') return [];
  const out = [];
  for (const shop of state.shops) {
    const from = [s.cashTrackingStart, shop.launchDate, addDays(today, -30)].filter(Boolean).sort().at(-1);
    const list = retainedOrders(orders, state.shops, { shopIds: [shop.id], start: from, end: today });
    const byDate = new Map();
    for (const o of list) { const r = byDate.get(o.date) || { orders: 0, units: 0, cost: 0, unknown: 0 }; const c = orderCogs(o, shop); r.orders++; if (c === null) r.unknown++; else r.cost += c; byDate.set(o.date, r); }
    for (const [date, r] of [...byDate.entries()].sort()) out.push({ sourceId: `supplier:${shop.id}:${date}`, shop: shop.id, shopName: shop.name, orderDate: date, plannedDate: addDays(date, 1), orders: r.orders, amount: r.unknown ? null : cents(r.cost), unknown: r.unknown, inProgress: date === today });
  }
  return out;
}
export function subscriptionItems(state, today, mode = 'live') {
  const rate = state.settings?.usdEurRate ?? 0.92; const out = [];
  for (const sub of activeSubs(state.subs, mode, today)) {
    const due = nextDue(sub, addDays(today, -7)); if (!due || due > addDays(today, 31)) continue;
    out.push({ sourceId: `subscription:${sub.id}:${due}`, shop: sub.shop, name: sub.name, date: due, amount: subscriptionEur(sub, rate) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
export function cashView({ state, orders, payoutsDocs, movements, metaInfo = [], now = new Date() }) {
  const today = todayParis(now); const s = { ...DEFAULT_SETTINGS, ...state.settings };
  const payouts = payoutsDocs.flatMap(d => (d.payouts || []).map(p => ({ ...p, shopId: d.shop })));
  const cal = buildPayoutCalendar(payouts, s, today, movements);
  const upcoming = cal.filter(p => p.direction === 'DEPOSIT' && ['expected', 'not_received'].includes(p.bankStatus) && !p.historical);
  const receivedToday = movements.filter(m => m.status === 'confirmed' && m.direction === 'in' && m.date === today).reduce((t, m) => t + m.amount, 0);
  const partial = payoutsDocs.some(d => d.error) || !payoutsDocs.length;
  const confirmedIds = new Set(movements.filter(m => m.status === 'confirmed').map(m => m.sourceId).filter(Boolean));
  const groups = new Map();
  for (const p of upcoming) { const k = p.expectedDate || 'à définir'; const g = groups.get(k) || { date: p.expectedDate, total: 0, items: [] }; g.total += p.amount; g.items.push(p); groups.set(k, g); }
  return {
    today, accountLabel: s.bankAccountLabel || 'Mon compte', balance: Number.isFinite(s.availableBalance) ? s.availableBalance : null, balanceUpdatedAt: s.balanceUpdatedAt || null, cashLastMovementAt: s.cashLastMovementAt || null,
    balanceStale: !s.balanceUpdatedAt || now - Date.parse(s.balanceUpdatedAt) > 72 * 3600000,
    expectedTotal: cents(upcoming.reduce((t, p) => t + p.amount, 0)), receivedToday: cents(receivedToday), partial,
    payoutErrors: payoutsDocs.filter(d => d.error).map(d => ({ shop: d.shop, error: d.error, fetchedAt: d.fetchedAt })),
    shopifyBalances: payoutsDocs.map(d => ({ shop: d.shop, balance: d.balance || [], fetchedAt: d.fetchedAt })),
    groups: [...groups.values()].sort((a, b) => (a.date || '9').localeCompare(b.date || '9')),
    history: cal.filter(p => !upcoming.includes(p)).sort((a, b) => b.sourceDate.localeCompare(a.sourceDate)),
    rule: s.payoutReceiptRule,
    supplier: supplierItems(state, orders, today).map(i => ({ ...i, confirmed: confirmedIds.has(i.sourceId), movement: movements.find(m => m.sourceId === i.sourceId && m.status === 'confirmed') || null })).filter(i => !i.confirmed || i.orderDate >= addDays(today, -7)),
    subscriptions: subscriptionItems(state, today).map(i => ({ ...i, confirmed: confirmedIds.has(i.sourceId) })),
    meta: metaInfo,
    movements: movements.filter(m => m.status === 'confirmed').sort((a, b) => (b.date + b.confirmedAt).localeCompare(a.date + a.confirmedAt)).slice(0, 200)
  };
}
// Confirmation d'un mouvement réel : transaction atomique et idempotente.
export function confirmMovement(store, input, now = new Date()) {
  const today = todayParis(now);
  const kind = input.kind; if (!KINDS[kind]) throw new Error('Type de mouvement inconnu.');
  const amount = Number(input.amount); if (!(amount > 0) || amount > 1e7) throw new Error('Montant réel strictement positif requis.');
  if (!isIsoDate(input.date) || input.date > today) throw new Error('Date réelle invalide ou future.');
  const requestId = String(input.requestId || ''); if (!/^[A-Za-z0-9-]{8,80}$/.test(requestId)) throw new Error('requestId manquant.');
  const note = String(input.note || '').slice(0, 200); const included = !!input.included;
  return store.tx(() => {
    const state = store.getState(); const movements = store.getMovements();
    const dup = movements.find(m => m.requestId === requestId); if (dup) return { movement: dup, duplicate: true, settings: state.settings };
    let sourceId = input.sourceId ? String(input.sourceId) : null;
    if (sourceId) {
      if (!/^(supplier|payout|subscription):[A-Za-z0-9_:./-]+$/.test(sourceId)) throw new Error('Source invalide.');
      const prev = movements.find(m => m.sourceId === sourceId && m.status === 'confirmed');
      if (prev) return { movement: prev, duplicate: true, settings: state.settings };
      const expectedKind = sourceId.split(':')[0]; if (expectedKind !== kind) throw new Error('Type incompatible avec la source.');
    }
    const shop = input.shop === 'Global' || state.shops.some(x => x.id === input.shop) ? input.shop : 'Global';
    const id = sourceId ? `mv:${sourceId}` : `mv:${requestId}`;
    const direction = DIRECTION[kind];
    const m = { id, requestId, kind, shop, direction, amount: cents(amount), date: input.date, label: KINDS[kind], note, dataset: 'live', status: 'confirmed', sourceId, plannedAmount: Number.isFinite(input.plannedAmount) ? input.plannedAmount : null, orderDate: input.orderDate || null, sourceDate: input.sourceDate || null, expectedDate: input.expectedDate || null, confirmedAt: now.toISOString(), included, source: sourceId ? 'source' : 'manual' };
    // Une revue « pas reçu » est remplacée proprement.
    const review = sourceId ? movements.find(x => x.sourceId === sourceId && x.status === 'not_received') : null;
    if (review) store.db.prepare('DELETE FROM cash_movements WHERE id=?').run(review.id);
    if (kind === 'other_out') {
      const eid = 'exp-' + requestId;
      state.expenses.push({ id: eid, amount: m.amount, category: 'Autre', date: m.date, shop, note: note || 'Dépense business confirmée en trésorerie', dataset: 'live', cashMovementId: id });
      m.expenseId = eid;
    }
    if (!included && Number.isFinite(state.settings.availableBalance)) state.settings.availableBalance = cents(state.settings.availableBalance + (direction === 'in' ? m.amount : -m.amount));
    state.settings.cashLastMovementAt = now.toISOString();
    store.putMovement(m); store.putState(state);
    return { movement: m, duplicate: false, settings: state.settings };
  });
}
export function reviewPayout(store, sourceId, now = new Date()) {
  if (!/^payout:[A-Za-z0-9_:./-]+$/.test(String(sourceId))) throw new Error('Versement invalide.');
  return store.tx(() => {
    const ms = store.getMovements();
    if (ms.some(m => m.sourceId === sourceId && m.status === 'confirmed')) throw new Error('Ce versement est déjà confirmé reçu.');
    const m = { id: `review:${sourceId}`, sourceId, kind: 'payout', status: 'not_received', confirmedAt: now.toISOString(), date: todayParis(now), amount: 0, direction: 'in', dataset: 'live' };
    store.putMovement(m); return m;
  });
}
export function setPayoutDate(store, sourceId, date) {
  if (!/^payout:[A-Za-z0-9_:./-]+$/.test(String(sourceId)) || !isIsoDate(date)) throw new Error('Versement ou date invalide.');
  return store.tx(() => {
    if (store.getMovements().some(m => m.sourceId === sourceId && m.status === 'confirmed')) throw new Error('Réception déjà confirmée : la date effective ne se corrige pas ici.');
    const st = store.getState(); st.settings.payoutReceiptDates = { ...(st.settings.payoutReceiptDates || {}), [sourceId]: date }; store.putState(st); return st.settings.payoutReceiptDates;
  });
}
export function setBalance(store, amount, now = new Date()) {
  const v = Number(amount); if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw new Error('Solde invalide.');
  return store.tx(() => { const st = store.getState(); st.settings.availableBalance = cents(v); st.settings.balanceUpdatedAt = now.toISOString(); if (!st.settings.cashTrackingStart) st.settings.cashTrackingStart = todayParis(now); store.putState(st); return st.settings; });
}
export function setMetaCashSettings(store, input, now = new Date()) {
  return store.tx(() => {
    const st = store.getState(); if (!st.shops.some(s => s.id === input.shop)) throw new Error('Boutique inconnue.');
    const threshold = Number(input.threshold), day = Number(input.billingDay);
    if (!(threshold >= 0) || !Number.isInteger(day) || day < 1 || day > 31) throw new Error('Seuil ou jour de facturation invalide.');
    const due = input.amountDue === '' || input.amountDue === null || input.amountDue === undefined ? null : Number(input.amountDue);
    if (due !== null && !(due >= 0)) throw new Error('Montant dû invalide.');
    st.settings.metaCash = { ...(st.settings.metaCash || {}), [input.shop]: { threshold, billingDay: day, amountDue: due, asOf: now.toISOString() } };
    store.putState(st); return st.settings.metaCash;
  });
}
