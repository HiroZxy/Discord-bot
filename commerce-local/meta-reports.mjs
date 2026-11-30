// Lectures Meta Marketing API (lecture seule, ads_read). Token en en-tête Authorization uniquement.
import { httpJson, ConnectorError } from './connectors.mjs';
import { deliveryMetrics, totalDelivery, budgetSummary, safeCreativeUrl } from './analytics.mjs';
import { todayParis } from './calculations.mjs';

export const META_VERSION = 'v26.0';
const COMMON = 'spend,impressions,clicks,inline_link_clicks,reach,actions,results,video_15_sec_watched_actions,video_p25_watched_actions,video_play_actions,video_thruplay_watched_actions';
export const accountResource = id => 'act_' + String(id).replace(/^act_/, '').replace(/\D/g, '');

function metaError(status, json) {
  const e = json?.error; const code = e?.code;
  if (status === 401 || code === 190) return new ConnectorError('Token Meta expiré ou invalide : génère un nouveau token ads_read.', 'auth');
  if (status === 403 || code === 10 || code === 200 || (code >= 200 && code < 300)) return new ConnectorError('Permission Meta insuffisante pour ce compte publicitaire (Afficher les performances requis).', 'permission');
  if (code === 100) return new ConnectorError('Requête Meta invalide pour ce compte (ID ou champ refusé).');
  if (status >= 400 || e) return new ConnectorError(`Meta a répondu une erreur${code ? ' (code ' + code + ')' : ''}.`);
  return null;
}
export async function metaGet(resource, params, token, opts = {}) {
  const version = opts.version || META_VERSION;
  if (!/^[A-Za-z0-9_/]+$/.test(resource)) throw new ConnectorError('Ressource Meta invalide.');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]));
  const { status, json } = await httpJson(`https://graph.facebook.com/${version}/${resource}?${qs}`, {
    ...opts, label: 'Meta', headers: { Authorization: `Bearer ${token}` },
    isThrottled: j => [4, 17, 80004, 613].includes(j?.error?.code)
  });
  const err = metaError(status, json); if (err) throw err;
  return json;
}
export async function metaPaged(resource, params, token, opts = {}, maxPages = 100) {
  const out = []; let after;
  for (let page = 0; page < maxPages; page++) {
    const json = await metaGet(resource, { ...params, after }, token, opts);
    out.push(...(json.data || []));
    if (!json.paging?.next) return out;
    after = json.paging?.cursors?.after;
    if (!after) throw new ConnectorError('Meta annonce une page suivante sans curseur : lecture interrompue.');
  }
  throw new ConnectorError('Plus de 100 pages Meta : lecture interrompue.');
}
export async function testMeta(cred, opts = {}) {
  const acc = await metaGet(accountResource(cred.accountId), { fields: 'id,name,currency,timezone_name' }, cred.token, opts);
  if (acc.currency !== 'EUR') throw new ConnectorError(`Compte Meta en ${acc.currency} : cette version ne gère que l’EUR.`);
  const y = new Date(Date.now() - 86400000); const yd = todayParis(y);
  await metaGet(accountResource(cred.accountId) + '/insights', { fields: 'spend', time_range: { since: yd, until: yd }, limit: 1 }, cred.token, opts);
  return { accountId: String(acc.id).replace(/^act_/, ''), name: acc.name, currency: acc.currency, timeZone: acc.timezone_name, timezoneOk: acc.timezone_name === 'Europe/Paris' };
}
export async function metaDailySpend(cred, since, until, opts = {}) {
  const acc = await metaGet(accountResource(cred.accountId), { fields: 'currency,timezone_name' }, cred.token, opts);
  if (acc.currency !== 'EUR') throw new ConnectorError('Compte Meta hors EUR : synchronisation refusée.');
  if (acc.timezone_name !== 'Europe/Paris') throw new ConnectorError(`Fuseau du compte Meta ${acc.timezone_name} : la synchronisation journalière exige Europe/Paris.`);
  const rows = await metaPaged(accountResource(cred.accountId) + '/insights', { fields: 'spend,date_start', level: 'account', time_increment: 1, time_range: { since, until }, limit: 500 }, cred.token, opts);
  return rows.map(r => ({ date: r.date_start, spend: Number(r.spend) || 0 }));
}
const eur = v => (v === undefined || v === null || v === '' ? null : Number(v) / 100);
function entity(raw, level, extra) {
  return { id: String(raw.id), name: raw.name || `${level} ${raw.id}`, status: raw.effective_status || 'UNKNOWN', startTime: raw.start_time || null, endTime: raw.end_time || raw.stop_time || null, dailyBudget: eur(raw.daily_budget), lifetimeBudget: eur(raw.lifetime_budget), campaignId: raw.campaign_id ? String(raw.campaign_id) : null, adsetId: raw.adset_id ? String(raw.adset_id) : null, ...extra };
}
function creativeOf(raw) {
  const c = raw.creative; if (!c) return null;
  return { title: c.title || c.name || '', body: c.body || '', thumbnail: safeCreativeUrl(c.thumbnail_url || c.image_url || ''), type: c.video_id || c.object_type === 'VIDEO' ? 'video' : 'image' };
}
export async function metaReport(cred, start, end, opts = {}, ctx = {}) {
  const res = accountResource(cred.accountId); const t = cred.token; const warnings = [];
  const base = { shopId: ctx.shopId, accountId: String(cred.accountId), accountName: cred.name || '' };
  const range = { since: start, until: end };
  const [camps, sets] = await Promise.all([
    metaPaged(res + '/campaigns', { fields: 'id,name,effective_status,start_time,stop_time,daily_budget,lifetime_budget', limit: 200 }, t, opts),
    metaPaged(res + '/adsets', { fields: 'id,name,campaign_id,effective_status,start_time,end_time,daily_budget,lifetime_budget', limit: 200 }, t, opts)
  ]);
  let adsRaw;
  try { adsRaw = await metaPaged(res + '/ads', { fields: 'id,name,campaign_id,adset_id,effective_status,creative{id,name,title,body,thumbnail_url,image_url,video_id,object_type}', limit: 200 }, t, opts); }
  catch (e) { if (e.kind !== 'permission') throw e; warnings.push('Aperçus des créatives indisponibles ; les métriques restent accessibles.'); adsRaw = await metaPaged(res + '/ads', { fields: 'id,name,campaign_id,adset_id,effective_status', limit: 200 }, t, opts); }
  const ins = level => metaPaged(res + '/insights', { level, fields: { campaign: 'campaign_id,campaign_name,', adset: 'adset_id,adset_name,campaign_id,campaign_name,', ad: 'ad_id,ad_name,campaign_id,adset_id,campaign_name,adset_name,', account: '' }[level] + COMMON, time_range: range, use_unified_attribution_setting: true, limit: 200 }, t, opts);
  const [ic, is, ia, iacc] = await Promise.all([ins('campaign'), ins('adset'), ins('ad'), ins('account')]);
  const build = (list, insights, level, idKey, nameKey) => {
    const map = new Map(list.map(r => [String(r.id), entity(r, level, { ...base, level, creative: level === 'ad' ? creativeOf(r) : undefined })]));
    for (const row of insights) {
      const id = String(row[idKey]);
      if (!map.has(id)) map.set(id, entity({ id, name: row[nameKey], effective_status: 'ARCHIVED', campaign_id: row.campaign_id, adset_id: row.adset_id }, level, { ...base, level }));
      map.get(id).metrics = deliveryMetrics(row);
    }
    for (const e of map.values()) if (!e.metrics) e.metrics = deliveryMetrics({});
    return [...map.values()];
  };
  const campaigns = build(camps, ic, 'campaign', 'campaign_id', 'campaign_name');
  const adsets = build(sets, is, 'adset', 'adset_id', 'adset_name');
  const ads = build(adsRaw, ia, 'ad', 'ad_id', 'ad_name');
  const totals = iacc[0] ? deliveryMetrics(iacc[0]) : totalDelivery(campaigns);
  const budget = budgetSummary(campaigns, adsets);
  return { totals, account: base, start, end, fetchedAt: new Date().toISOString(), campaigns, adsets, ads, budget, warnings };
}
export async function metaEntityDaily(cred, level, id, start, end, opts = {}) {
  if (!['campaign', 'adset', 'ad', 'account'].includes(level)) throw new ConnectorError('Niveau Meta invalide.');
  const params = { level, fields: 'date_start,' + COMMON, time_increment: 1, time_range: { since: start, until: end }, use_unified_attribution_setting: true, limit: 500 };
  if (level !== 'account') { if (!/^\d+$/.test(String(id))) throw new ConnectorError('Identifiant d’entité invalide.'); params.filtering = [{ field: `${level}.id`, operator: 'IN', value: [String(id)] }]; }
  const rows = await metaPaged(accountResource(cred.accountId) + '/insights', params, cred.token, opts);
  return rows.map(r => ({ date: r.date_start, ...deliveryMetrics(r) }));
}
export async function metaHourly(cred, date, opts = {}) {
  const rows = await metaPaged(accountResource(cred.accountId) + '/insights', { fields: 'spend,date_start', level: 'account', time_range: { since: date, until: date }, time_increment: 1, breakdowns: 'hourly_stats_aggregated_by_advertiser_time_zone', limit: 500 }, cred.token, opts);
  const hours = Array(24).fill(0);
  for (const r of rows) { const h = Number(String(r.hourly_stats_aggregated_by_advertiser_time_zone || '').slice(0, 2)); if (Number.isInteger(h) && h >= 0 && h < 24) hours[h] += Number(r.spend) || 0; }
  return hours;
}
export async function metaBalance(cred, opts = {}) {
  const acc = await metaGet(accountResource(cred.accountId), { fields: 'balance,currency' }, cred.token, opts);
  return { amountDue: acc.balance !== undefined ? Number(acc.balance) / 100 : null, currency: acc.currency, asOf: new Date().toISOString() };
}
