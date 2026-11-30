// Modèle d'objectifs ROAS : ne réécrit jamais les ventes ni le bénéfice historique.
import { retainedOrders, orderUnits, gridFor, gridCost, addDays, daysBetween, DEFAULT_SETTINGS, enumerateDays } from './calculations.mjs';
import { classifyPayment } from './payments.mjs';
import { subscriptionDayCost } from './subscriptions.mjs';

export const TARGETS = [{ key: 'be', label: 'Break-even', m: 0 }, { key: 't20', label: 'Target · 20 %', m: 0.2 }, { key: 's40', label: 'Surf scaling · 40 %', m: 0.4 }];

export function roasModel({ state, orders, shops = state.shops, shopId = 'all', today, currentRoas = null, mode = state.mode }) {
  const s = { ...DEFAULT_SETTINGS, ...state.settings };
  const selected = shopId && shopId !== 'all' ? shops.filter(x => x.id === shopId) : shops;
  const ids = selected.map(x => x.id);
  const refStart = s.roasReferenceStart || selected.map(x => x.launchDate).filter(Boolean).sort()[0] || today;
  const list = retainedOrders(orders, shops, { shopIds: ids, start: refStart, end: today });
  const N = list.length, nDays = Math.max(1, daysBetween(refStart, today) + 1);
  const qObserved = N / nDays;
  const fixedQ = Number(s.roasOrdersPerDay) > 0 ? Number(s.roasOrdersPerDay) : null;
  const Q = fixedQ ?? qObserved;
  const observedAov = N ? list.reduce((t, o) => t + o.gross - o.refunds, 0) / N : null;
  const P = Number(s.roasReferenceAov) > 0 ? Number(s.roasReferenceAov) : observedAov;
  const byShop = new Map(shops.map(x => [x.id, x]));
  let C = 0, unknownCost = 0, F = 0;
  for (const o of list) {
    const shop = byShop.get(o.shopId); const n = orderUnits(o, shop); const c = n === null ? null : gridCost(gridFor(shop, today), n);
    if (c === null) unknownCost++; else C += c;
    const method = o.paymentMethod || classifyPayment((o.payments || [])[0] || {}).method;
    const rate = shop?.paymentRates?.[method] || shop?.paymentRates?.CARTE;
    if (rate && P) F += P * rate.percent / 100 + rate.fixed;
  }
  C = N && !unknownCost ? C / N : null; F = N ? F / N : null;
  const subsToday = (state.subs || []).filter(x => !x.deleted && (x.dataset || 'live') === mode && (x.shop === 'Global' || ids.includes(x.shop))).reduce((t, x) => t + subscriptionDayCost(x, today, s.usdEurRate), 0);
  const others = (state.expenses || []).filter(e => !e.deleted && (e.dataset || 'live') === mode && e.date >= refStart && e.date <= today && e.category !== 'Pub' && e.category !== 'Facture fournisseur' && (e.shop === 'Global' || ids.includes(e.shop))).reduce((t, e) => t + e.amount, 0);
  const aDay = subsToday + others / nDays;
  const aOrder = Q > 0 ? aDay / Q : null;
  const t = (Number(s.metaLocationRate) || 0) / 100;
  const u = s.microSimulationEnabled ? (Number(s.microSimulationRate) || 0) / 100 : 0;
  let reason = null;
  if (!N) reason = 'Aucune commande depuis le début du mix.'; else if (C === null) reason = `${unknownCost} commande(s) sans coût produit connu.`; else if (!(Q > 0)) reason = 'Volume de commandes nul.';
  const thresholds = TARGETS.map(x => {
    if (reason) return { ...x, value: null, spendMax: null, reason };
    const envelope = P * (1 - x.m - u) - C - F - aOrder;
    if (envelope <= 0) return { ...x, value: null, spendMax: null, envelope, reason: 'Enveloppe publicitaire nulle ou négative avec ces coûts.' };
    const spendMax = envelope / (1 + t);
    const value = P / spendMax;
    return { ...x, value, spendMax, envelope, reached: currentRoas !== null && currentRoas >= value, gap: currentRoas === null ? null : currentRoas - value };
  });
  return { P, observedAov, C, F, aDay, Q, qObserved, volumeSource: fixedQ ? 'base fixée' : 'moyenne observée', aOrder, t, u, refStart, N, nDays, unknownCost, thresholds, reason };
}
