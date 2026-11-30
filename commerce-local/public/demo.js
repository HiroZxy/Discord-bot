// Données de démonstration synthétiques et déterministes. Jamais utilisées en mode « Données réelles ».
import { addDays, todayParis, enumerateDays } from '/calculations.mjs';
import { DEFAULT_PAYMENT_RATES } from '/payments.mjs';
import { deliveryMetrics, totalDelivery, budgetSummary } from '/analytics.mjs';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const seedOf = str => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function buildDemo(today = todayParis()) {
  const launch = addDays(today, -75);
  const shops = [
    { id: 'demo-1', name: 'Boutique Démo', domain: '', launchDate: launch, paymentRate: 1.5, paymentRates: structuredClone(DEFAULT_PAYMENT_RATES), excludedTags: ['test-interne'], ignoredProductTitles: [], unitsByTitle: { 'Article Démo A': 1, 'Lot x2 Article Démo A': 2, 'Livraison express': 0 }, grids: [{ effective: launch, prices: [4.1, 6.3, 8.5, 10.7], extra: 1.9, label: 'Grille fictive' }] },
    { id: 'demo-2', name: 'Boutique Démo 2', domain: '', launchDate: addDays(today, -40), paymentRate: 1.5, paymentRates: structuredClone(DEFAULT_PAYMENT_RATES), excludedTags: [], ignoredProductTitles: [], unitsByTitle: { 'Article Démo B': 1, 'Livraison express': 0 }, grids: [{ effective: addDays(today, -40), prices: [5.2, 8.4, 11.6], extra: 3, label: 'Grille fictive' }] }
  ];
  const orders = [], ads = [];
  const methods = [{ gateway: 'shopify_payments', paymentDetails: { __typename: 'CardPaymentDetails', company: 'Visa' } }, { gateway: 'paypal', paymentDetails: null }, { gateway: 'shopify_payments', paymentDetails: { __typename: 'CardPaymentDetails', wallet: 'APPLE_PAY', company: 'Mastercard' } }, { gateway: 'klarna', paymentDetails: { __typename: 'LocalPaymentMethodsPaymentDetails', paymentMethodName: 'klarna' } }];
  for (const shop of shops) {
    for (const date of enumerateDays(shop.launchDate, today)) {
      const r = rng(seedOf(shop.id + date)); const age = enumerateDays(shop.launchDate, date).length;
      const base = shop.id === 'demo-1' ? 4 + Math.min(10, age / 6) : 2 + Math.min(5, age / 8);
      const n = Math.max(0, Math.round(base + (r() - 0.5) * 5) - (date === today ? 3 : 0));
      for (let i = 0; i < n; i++) {
        const k = r(); const lot = shop.id === 'demo-1' && k > 0.62; const qty = k > 0.9 ? 2 : 1;
        const title = shop.id === 'demo-1' ? (lot ? 'Lot x2 Article Démo A' : 'Article Démo A') : 'Article Démo B';
        const gross = Math.round(((lot ? 49.9 : shop.id === 'demo-1' ? 29.9 : 39.9) * qty + (r() > 0.85 ? 4.9 : 0)) * 100) / 100;
        const m = methods[r() < 0.62 ? 0 : r() < 0.55 ? 1 : r() < 0.6 ? 2 : 3];
        const refunded = r() > 0.96;
        orders.push({ shopId: shop.id, id: `gid://demo/Order/${shop.id}-${date}-${i}`, name: `#D${date.replaceAll('-', '').slice(2)}${i}`, date, gross, refunds: refunded ? gross : 0, paid: true, test: false, excluded: false, tags: r() > 0.99 ? ['test-interne'] : [], lines: [{ quantity: qty, title, variantTitle: null }, ...(gross % 1 > 0.85 || r() > 0.93 ? [{ quantity: 1, title: 'Livraison express', variantTitle: null }] : [])], units: null, payments: [{ id: `gid://demo/OrderTransaction/${i}`, amount: gross, formattedGateway: m.gateway, ...m }], realFees: r() > 0.5 ? Math.round((gross * 0.015 + 0.25) * 100) / 100 : null, realFeeSource: null, gateways: [m.gateway] });
      }
      const spend = date > today ? 0 : Math.round((shop.id === 'demo-1' ? 55 + age * 1.4 : 25 + age * 0.9) * (0.8 + r() * 0.4) * (date === today ? 0.45 : 1) * 100) / 100;
      ads.push({ shopId: shop.id, accountId: shop.id === 'demo-1' ? '100000001' : '100000002', date, spend });
    }
  }
  for (const o of orders) if (o.realFees !== null) o.realFeeSource = 'order_transactions';
  const subs = [
    { id: 'demo-sub-1', name: 'Outil de création (démo)', amount: 19, currency: 'USD', frequency: 'monthly', start: launch, next: addDays(today, 2), billingDay: Number(addDays(today, 2).slice(8)), shop: 'Global', notes: 'Abonnement fictif', cancelled: null, dataset: 'demo' },
    { id: 'demo-sub-2', name: 'Application avis (démo)', amount: 15, currency: 'EUR', frequency: 'monthly', start: launch, next: addDays(today, 9), billingDay: Number(addDays(today, 9).slice(8)), shop: 'demo-1', notes: '', cancelled: null, dataset: 'demo' },
    { id: 'demo-sub-3', name: 'Nom de domaine (démo)', amount: 14, currency: 'EUR', frequency: 'annual', start: launch, next: addDays(today, 120), shop: 'Global', notes: '', cancelled: null, dataset: 'demo' }
  ];
  const expenses = [
    { id: 'demo-exp-1', amount: 120, category: 'UGC & création', date: addDays(today, -4), shop: 'demo-1', note: 'Vidéo UGC fictive', dataset: 'demo' },
    { id: 'demo-exp-2', amount: 35, category: 'Échantillons', date: addDays(today, -11), shop: 'demo-2', note: 'Échantillons fictifs', dataset: 'demo' },
    { id: 'demo-exp-3', amount: 30, category: 'Pub', date: addDays(today, -2), shop: 'demo-1', note: 'Placement manuel fictif', dataset: 'demo' }
  ];
  return { shops, orders, ads, subs, expenses };
}

export function demoReport(shopIds, start, end, today = todayParis()) {
  const campaigns = [], adsets = [], ads = [];
  const names = [['Prospection · vidéos', 'Large', 'Intérêts démo'], ['Retargeting · 7 jours', 'Visiteurs', 'Paniers'], ['Test créatives', 'Angle A', 'Angle B']];
  for (const shopId of shopIds) {
    names.forEach(([cname, ...sets], ci) => {
      const cid = `${shopId === 'demo-1' ? 1 : 2}00${ci + 1}`; const scheduled = ci === 2 && shopId === 'demo-2';
      const camp = { id: cid, name: cname + (shopId === 'demo-2' ? ' · Démo 2' : ''), status: 'ACTIVE', startTime: scheduled ? addDays(today, 2) + 'T08:00:00+0100' : addDays(today, -60) + 'T08:00:00+0100', endTime: null, dailyBudget: ci === 0 ? 80 : null, lifetimeBudget: null, level: 'campaign', shopId, accountId: shopId === 'demo-1' ? '100000001' : '100000002', accountName: 'Compte démo', campaignId: null };
      campaigns.push(camp);
      sets.forEach((sname, si) => {
        const sid = cid + `0${si + 1}`;
        adsets.push({ id: sid, name: sname, status: ci === 1 && si === 1 ? 'PAUSED' : 'ACTIVE', startTime: camp.startTime, endTime: null, dailyBudget: ci === 0 ? null : 20 + si * 10, lifetimeBudget: null, level: 'adset', shopId, accountId: camp.accountId, accountName: camp.accountName, campaignId: cid });
        for (let ai = 0; ai < 2; ai++) {
          const aid = sid + `0${ai + 1}`;
          ads.push({ id: aid, name: `Publicité ${ai === 0 ? 'vidéo' : 'image'} ${si + 1}.${ai + 1}`, status: 'ACTIVE', level: 'ad', shopId, accountId: camp.accountId, accountName: camp.accountName, campaignId: cid, adsetId: sid, creative: { title: 'Titre d’annonce fictif', body: 'Texte d’annonce de démonstration.\nAucune donnée réelle.', thumbnail: null, type: ai === 0 ? 'video' : 'image' } });
        }
      });
    });
  }
  const days = enumerateDays(start, end).length;
  const metricsFor = (id, scale) => { const r = rng(seedOf(id + start + end)); const spend = scheduledSpend(id) ? 0 : Math.round(days * scale * (8 + r() * 30) * 100) / 100; const imp = Math.round(spend * (55 + r() * 30)); const clicks = Math.round(imp * (0.012 + r() * 0.02)); const plays = Math.round(imp * 0.6); return deliveryMetrics({ spend, impressions: imp, clicks: Math.round(clicks * 1.4), inline_link_clicks: clicks, reach: Math.round(imp / (1.3 + r())), actions: [{ action_type: 'video_view', value: Math.round(imp * (0.2 + r() * 0.15)) }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: Math.round(clicks * (0.02 + r() * 0.03)) }, { action_type: 'offsite_conversion.fb_pixel_add_to_cart', value: Math.round(clicks * (0.08 + r() * 0.05)) }], video_15_sec_watched_actions: [{ value: Math.round(plays * 0.18) }], video_p25_watched_actions: [{ value: Math.round(plays * 0.25) }], video_play_actions: [{ value: plays }], video_thruplay_watched_actions: [{ value: Math.round(plays * 0.12) }] }); };
  function scheduledSpend(id) { return campaigns.find(c => id.startsWith(c.id) && c.startTime > today + 'T23'); }
  for (const a of ads) a.metrics = metricsFor(a.id, 0.5);
  for (const s of adsets) s.metrics = totalDelivery(ads.filter(a => a.adsetId === s.id).map(a => ({ metrics: a.metrics })));
  for (const c of campaigns) c.metrics = totalDelivery(adsets.filter(s => s.campaignId === c.id).map(s => ({ metrics: s.metrics })));
  for (const e of [...ads, ...adsets, ...campaigns]) { if (e.metrics.results === null) e.metrics.results = 0; e.metrics.reach = e.metrics.reach ?? null; }
  const totals = totalDelivery(campaigns.map(c => ({ metrics: c.metrics })));
  totals.reach = shopIds.length > 1 ? null : Math.round(totals.impressions / 1.6); totals.frequency = totals.reach ? totals.impressions / totals.reach : null;
  return { demo: true, start, end, totals, campaigns, adsets, ads, budget: budgetSummary(campaigns, adsets), warnings: [], accounts: [{ accountId: 'demo', name: 'Compte démo', fresh: true }], fetchedAt: new Date().toISOString(), budgetHistory: enumerateDays(addDays(today, -6), today).reverse().map(d => ({ date: d, shop: shopIds[0], daily: 120 + (d.charCodeAt(9) % 3) * 10, observedAt: d + 'T10:00:00.000Z' })) };
}
export function demoDaily(entity, start, end) {
  return enumerateDays(start, end).map(date => { const r = rng(seedOf(entity + date)); const spend = Math.round((10 + r() * 40) * 100) / 100; const imp = Math.round(spend * 70); const clicks = Math.round(imp * 0.018); return { date, ...deliveryMetrics({ spend, impressions: imp, inline_link_clicks: clicks, clicks, reach: Math.round(imp / 1.5), actions: [{ action_type: 'video_view', value: Math.round(imp * 0.27) }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: Math.round(clicks * 0.03) }, { action_type: 'offsite_conversion.fb_pixel_add_to_cart', value: Math.round(clicks * 0.1) }], video_15_sec_watched_actions: [{ value: Math.round(imp * 0.07) }], video_p25_watched_actions: [{ value: Math.round(imp * 0.1) }], video_play_actions: [{ value: Math.round(imp * 0.6) }] }) }; });
}
export function demoHourly(date, today, nowHour) {
  const r = rng(seedOf('h' + date));
  return { date, hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, spend: date === today && h > nowHour ? null : Math.round((h < 7 ? 1 : 3 + r() * 6) * 100) / 100, current: date === today && h === nowHour })), fetchedAt: new Date().toISOString(), demo: true };
}
