// Plusieurs comptes Meta par boutique : sync indépendante, rapports cumulés, cache par compte.
import { metaDailySpend, metaReport, metaEntityDaily, metaHourly, metaBalance, testMeta, META_VERSION } from './meta-reports.mjs';
import { totalDelivery, budgetSummary } from './analytics.mjs';
import { todayParis } from './calculations.mjs';

const TTL = 900000, HOURLY_TTL = 300000;
export const normId = id => String(id || '').replace(/^act_/, '').trim();

export async function addOrUpdateMetaAccount(store, shopId, { accountId, token }, opts = {}) {
  const id = normId(accountId);
  if (!/^\d{5,25}$/.test(id)) throw new Error('ID de compte publicitaire invalide (chiffres uniquement, avec ou sans act_).');
  if (!token || token.length < 20) throw new Error('Token Meta manquant ou trop court.');
  const state = store.getState();
  for (const s of state.shops) if (s.id !== shopId && store.metaAccounts(s.id).some(a => a.accountId === id)) throw new Error('Ce compte publicitaire est déjà relié à une autre boutique : définis d’abord une règle de répartition pour éviter un double comptage.');
  const info = await testMeta({ accountId: id, token }, opts);
  const existed = store.metaAccounts(shopId).some(a => a.accountId === id);
  store.setCredential(shopId, `meta:${id}`, { accountId: id, token, version: META_VERSION, name: info.name });
  if (store.getCredential(shopId, 'meta') && normId(store.getCredential(shopId, 'meta').accountId) === id) store.deleteCredential(shopId, 'meta');
  store.setStatus(shopId, `meta:${id}`, { name: info.name, testedAt: new Date().toISOString(), timeZone: info.timeZone, error: info.timezoneOk ? null : `Fuseau ${info.timeZone} : synchronisation journalière refusée (Europe/Paris requis).` });
  store.cacheInvalidateAggregates(shopId);
  return { accountId: id, name: info.name, updated: existed, timeZone: info.timeZone, timezoneOk: info.timezoneOk };
}

export async function syncMetaShop(store, shop, opts = {}, now = new Date()) {
  const today = todayParis(now); const results = [];
  for (const acc of store.metaAccounts(shop.id)) {
    const key = `meta:${acc.accountId}`;
    store.setStatus(shop.id, key, { running: true });
    try {
      const rows = await metaDailySpend(acc, shop.launchDate, today, opts);
      store.replaceMetaRange(shop.id, acc.accountId, shop.launchDate, today, rows); // remplace seulement la plage de CE compte, après lecture complète
      let budgetMsg = '';
      try {
        const rep = await metaReport(acc, today, today, opts, { shopId: shop.id });
        store.cacheSet(`account:v3:${shop.id}:${today}:${today}:report:${acc.accountId}`, rep);
        store.recordBudget(shop.id + ':' + acc.accountId, today, { observedAt: now.toISOString(), daily: rep.budget.daily, lifetime: rep.budget.lifetime, unknown: rep.budget.unknown });
      } catch (e) { budgetMsg = ' Budget actuel non lu : ' + e.message; }
      try { store.cacheSet(`billing:${shop.id}:${acc.accountId}`, await metaBalance(acc, opts)); } catch {}
      store.setStatus(shop.id, key, { running: false, lastSync: now.toISOString(), error: null, message: `${rows.length} jour(s) importé(s).${budgetMsg}`, name: acc.name });
      results.push({ provider: key, ok: true, days: rows.length });
    } catch (e) {
      store.setStatus(shop.id, key, { running: false, error: e.message, message: 'Historique conservé · inclus dans les totaux' });
      results.push({ provider: key, ok: false, error: e.message });
    }
  }
  store.cacheInvalidateAggregates(shop.id);
  return results;
}

function mergeEntities(reports, k) { return reports.flatMap(r => r[k] || []); }
export async function shopMetaReport(store, shop, start, end, refresh = false, opts = {}) {
  const accounts = store.metaAccounts(shop.id);
  const reports = [], warnings = [], accountsInfo = [];
  let stale = false, partial = false;
  for (const acc of accounts) {
    const key = `account:v3:${shop.id}:${start}:${end}:report:${acc.accountId}`;
    const cached = store.cacheGet(key);
    if (cached && !refresh && Date.now() - Date.parse(cached.fetchedAt) < TTL) { reports.push(cached); accountsInfo.push({ accountId: acc.accountId, name: acc.name, fresh: true, fetchedAt: cached.fetchedAt }); continue; }
    try {
      const rep = await metaReport(acc, start, end, opts, { shopId: shop.id });
      store.cacheSet(key, rep); reports.push(rep); accountsInfo.push({ accountId: acc.accountId, name: acc.name, fresh: true, fetchedAt: rep.fetchedAt });
      warnings.push(...rep.warnings);
    } catch (e) {
      partial = true;
      if (cached) { stale = true; reports.push(cached); warnings.push(`Compte ${acc.name || acc.accountId} : actualisation impossible (${e.message}). Rapport du ${new Date(cached.fetchedAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} affiché.`); accountsInfo.push({ accountId: acc.accountId, name: acc.name, fresh: false, fetchedAt: cached.fetchedAt, error: e.message }); }
      else { warnings.push(`Compte ${acc.name || acc.accountId} : ${e.message} Ses dépenses déjà importées restent dans les totaux, mais ses campagnes et métriques de diffusion sont incomplètes.`); accountsInfo.push({ accountId: acc.accountId, name: acc.name, fresh: false, error: e.message }); }
    }
  }
  const campaigns = mergeEntities(reports, 'campaigns'), adsets = mergeEntities(reports, 'adsets'), ads = mergeEntities(reports, 'ads');
  const totals = reports.length === 1 ? reports[0].totals : totalDelivery(reports.map(r => ({ metrics: r.totals })));
  if (reports.length > 1) { totals.reach = null; totals.frequency = null; }
  const freshReports = reports.filter((r, i) => accountsInfo.find(a => a.accountId === r.account.accountId)?.fresh);
  const budget = budgetSummary(mergeEntities(freshReports, 'campaigns'), mergeEntities(freshReports, 'adsets'));
  budget.unknownAccounts = accountsInfo.filter(a => !a.fresh).length;
  return { shopId: shop.id, start, end, totals, campaigns, adsets, ads, budget, warnings, stale, partial, accounts: accountsInfo, fetchedAt: new Date().toISOString() };
}
export async function shopEntityDaily(store, shop, level, id, start, end, opts = {}) {
  const accounts = store.metaAccounts(shop.id);
  const key = `v3:${shop.id}:${start}:${end}:daily:${level}:${id || 'all'}`;
  const cached = store.cacheGet(key);
  if (cached && Date.now() - Date.parse(cached.fetchedAt) < TTL) return cached;
  try {
    let daily = [];
    if (level === 'account') { for (const a of accounts) daily.push(...await metaEntityDaily(a, 'account', null, start, end, opts)); }
    else {
      const owner = accounts.find(a => [...['campaigns', 'adsets', 'ads']].some(k => (store.cacheGet(`account:v3:${shop.id}:${start}:${end}:report:${a.accountId}`)?.[k] || []).some(e => e.id === String(id)))) || accounts[0];
      if (owner) daily = await metaEntityDaily(owner, level, id, start, end, opts);
    }
    const doc = { daily, fetchedAt: new Date().toISOString() }; store.cacheSet(key, doc); return doc;
  } catch (e) { if (cached) return { ...cached, stale: true, warning: e.message }; throw e; }
}
export async function shopHourly(store, shop, date, refresh = false, opts = {}, now = new Date()) {
  const key = `v3:${shop.id}:${date}:${date}:hourly`;
  const cached = store.cacheGet(key);
  if (cached && !refresh && Date.now() - Date.parse(cached.fetchedAt) < HOURLY_TTL) return cached;
  const accounts = store.metaAccounts(shop.id); const hours = Array(24).fill(0); const warnings = [];
  let ok = 0;
  for (const a of accounts) { try { (await metaHourly(a, date, opts)).forEach((v, h) => { hours[h] += v; }); ok++; } catch (e) { warnings.push(`${a.name || a.accountId} : ${e.message}`); } }
  if (accounts.length && !ok) { if (cached) return { ...cached, stale: true, warnings }; throw new Error(warnings.join(' ')); }
  const today = todayParis(now);
  const curHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(now));
  const slots = hours.map((v, h) => ({ hour: h, spend: date === today && h > curHour ? null : v, current: date === today && h === curHour }));
  const doc = { date, hours: slots, partial: ok < accounts.length, warnings, fetchedAt: new Date().toISOString() };
  store.cacheSet(key, doc); return doc;
}
export function currentBudgets(store, shop) {
  const obs = store.getBudgets().filter(b => b.shop.startsWith(shop.id + ':'));
  return obs;
}
