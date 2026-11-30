// Onglet Meta, explorateur campagnes / ensembles / publicités, budgets publicitaires, heures Meta.
import { app, $, $$, esc, money, pct, ratio, int, fmt, icon, logo, source, settings, period, compute, filtersHtml, bindFilters, bindHrefs, compactKpi, chartBlock, chartData, mount, bindChartPeriods, emptyRow, dateLabel, dateTime, api, sound, today, shopName, isDemo, toast, downloadCsv } from '/core.js';
import { summarize, todayParis, parisHour, addDays, formatDateFr, frNumber, csvEscape } from '/calculations.mjs';
import { totalDelivery, budgetSummary, deliveryState, safeCreativeUrl } from '/analytics.mjs';
import { demoReport, demoDaily, demoHourly } from '/demo.js';

const bodyMode = () => { try { return sessionStorage.getItem('commerce-body-mode') || '15'; } catch { return '15'; } };
const body = m => bodyMode() === '25' ? m.bodyRate25 : m.bodyRate;
const selectedShops = () => { const shops = source().shops; return app.ui.shopId === 'all' ? shops : shops.filter(s => s.id === app.ui.shopId); };
const metaShops = () => selectedShops().filter(s => isDemo() || (app.data?.connections || []).some(c => c.provider === 'meta' && c.shop === s.id));

export async function getReport(range = period(), refresh = false) {
  const shops = metaShops(); const key = [app.state.mode, shops.map(s => s.id).join(','), range.start, range.end].join(':');
  if (!refresh && app.metaCache.has(key)) return app.metaCache.get(key);
  let rep;
  if (isDemo()) rep = demoReport(shops.map(s => s.id), range.start, range.end, today());
  else {
    if (!shops.length) return { empty: true, campaigns: [], adsets: [], ads: [], totals: totalDelivery([]), budget: { daily: 0, lifetime: 0, unknown: 0 }, warnings: [], budgetHistory: [], accounts: [] };
    const parts = []; const warnings = [];
    for (const s of shops) { try { parts.push(await api(`/api/meta-report?shopId=${encodeURIComponent(s.id)}&start=${range.start}&end=${range.end}${refresh ? '&refresh=1' : ''}`)); } catch (e) { warnings.push(`${s.name} : ${e.message}`); } }
    const camp = parts.flatMap(p => p.campaigns), sets = parts.flatMap(p => p.adsets), ads = parts.flatMap(p => p.ads);
    const totals = parts.length === 1 ? parts[0].totals : totalDelivery(parts.map(p => ({ metrics: p.totals })));
    if (parts.length > 1) { totals.reach = null; totals.frequency = null; }
    rep = { campaigns: camp, adsets: sets, ads, totals, budget: { daily: parts.reduce((t, p) => t + p.budget.daily, 0), lifetime: parts.reduce((t, p) => t + p.budget.lifetime, 0), unknown: parts.reduce((t, p) => t + p.budget.unknown, 0), unknownAccounts: parts.reduce((t, p) => t + (p.budget.unknownAccounts || 0), 0) }, warnings: [...warnings, ...parts.flatMap(p => p.warnings)], stale: parts.some(p => p.stale), partial: parts.some(p => p.partial) || warnings.length > 0, budgetHistory: parts.flatMap(p => p.budgetHistory || []), accounts: parts.flatMap(p => p.accounts || []), fetchedAt: parts.map(p => p.fetchedAt).sort()[0] };
  }
  app.metaCache.set(key, rep); return rep;
}
const STATUS = { ACTIVE: 'Active', PAUSED: 'En pause', ARCHIVED: 'Archivée', DELETED: 'Supprimée', SCHEDULED: 'Programmée', FINISHED: 'Terminée', CAMPAIGN_PAUSED: 'Campagne en pause', ADSET_PAUSED: 'Ensemble en pause', WITH_ISSUES: 'Problème', IN_PROCESS: 'En cours de traitement', DISAPPROVED: 'Refusée', PENDING_REVIEW: 'En examen' };
const statusHtml = e => { const st = deliveryState(e); return `<span class="delivery-status ${st === 'ACTIVE' ? 'on' : ''}"><i></i>${STATUS[st] || esc(st)}</span>${st === 'SCHEDULED' && e.startTime ? `<small class="grid-label">Démarre le ${dateTime(e.startTime)}</small>` : ''}`; };
const kpiList = (m, { orders = null, metaCost = null, attributed = false } = {}) => [
  ['impressions', 'Impressions', m.impressions, 'number'], ['cpm', 'CPM', m.cpm, 'money'], ['ctr', 'CTR (taux de clics sur lien)', m.ctr, 'percent'], ['cpc', 'CPC sur lien', m.cpc, 'money'],
  attributed ? ['results', resultLabel(m), m.mixedResults ? null : m.results, 'number'] : ['orders', 'Commandes Shopify', orders, 'number'],
  attributed ? ['costPerResult', 'Coût par résultat · Meta', m.costPerResult, 'money'] : ['metaPerOrder', 'Coût / commande Shopify', metaCost, 'money'],
  ['addToCart', 'Ajouts au panier · Meta', m.addToCart, 'number'], ['costPerAddToCart', 'Coût par ajout au panier', m.costPerAddToCart, 'money'], ['hookRate', 'Hook rate', m.hookRate, 'percent'], ['bodyRate', 'Body rate', body(m), 'percent'], ['frequency', 'Répétition', m.frequency, 'ratio'], ['reach', 'Couverture', m.reach, 'number']];
function resultLabel(m) { if (m.mixedResults) return 'Résultats · objectifs différents'; const t = m.resultType || ''; return /purchase/.test(t) ? 'Achats attribués · Meta' : /lead/.test(t) ? 'Prospects · Meta' : /add_to_cart/.test(t) ? 'Paniers attribués · Meta' : 'Résultats · Meta'; }
const formulas = () => `<details class="kpi-definitions"><summary>Formules vidéo et attribution Meta</summary><p>Hook rate = vues vidéo 3 s ÷ impressions × 100. Body rate = vues 15 s (ou 25 %) ÷ vues 3 s × 100. CTR = clics sur lien ÷ impressions × 100 ; CPC = spend ÷ clics sur lien ; CPM = spend ÷ impressions × 1 000 ; répétition = impressions ÷ couverture. Les résultats par campagne sont attribués par Meta et ne remplacent jamais les ventes Shopify.</p><label>Formule du body rate <select id="body-mode"><option value="15" ${bodyMode() === '15' ? 'selected' : ''}>Vues à 15 s / vues à 3 s</option><option value="25" ${bodyMode() === '25' ? 'selected' : ''}>Vues à 25 % / vues à 3 s</option></select></label></details>`;
function bindFormulas(root) { const s = $('#body-mode', root); if (s) s.onchange = () => { try { sessionStorage.setItem('commerce-body-mode', s.value); } catch {} app.rerender(); }; }
const COLS = [['spend', 'Dépenses', 'money'], ['impressions', 'Impressions', 'number'], ['cpm', 'CPM', 'money'], ['ctr', 'CTR (taux de clics sur lien)', 'percent'], ['cpc', 'CPC sur lien', 'money'], ['results', 'Résultats · Meta', 'number'], ['costPerResult', 'Coût par résultat · Meta', 'money'], ['addToCart', 'Ajouts au panier · Meta', 'number'], ['costPerAddToCart', 'Coût par ajout au panier', 'money'], ['hookRate', 'Hook rate', 'percent'], ['bodyRate', 'Body rate', 'percent'], ['frequency', 'Répétition', 'ratio'], ['linkClicks', 'Clics sur lien', 'number']];
const cell = (m, k, t) => fmt(k === 'bodyRate' ? body(m) : k === 'results' && m.mixedResults ? null : m[k], t);
function entityTable(list, level, emptyText) {
  return `<div class="table-wrap meta-table-wrap"><table class="entity-table"><thead><tr><th>${level === 'campaign' ? 'Campagne' : level === 'adset' ? 'Ensemble de publicités' : 'Publicité'}</th><th>Statut actuel</th>${COLS.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${list.map(e => `<tr><td><button class="entity-name" data-href="#/meta/${level}/${encodeURIComponent(e.shopId)}/${encodeURIComponent(e.id)}">${icon(level === 'ad' ? (e.creative?.type === 'video' ? 'play' : 'image') : 'layers')}<span>${esc(e.name)}<small>${esc(shopName(e.shopId))}${e.accountName ? ' · ' + esc(e.accountName) : ''}</small></span>${icon('chevron')}</button></td><td>${statusHtml(e)}</td>${COLS.map(([k, , t]) => `<td>${cell(e.metrics || {}, k, t)}</td>`).join('')}</tr>`).join('') || emptyRow(COLS.length + 2, emptyText)}</tbody></table></div>`;
}

export function renderMetaTab(view, { header, preamble, bindCommon }) {
  const range = period(); const days = compute(range); const t = summarize(days); const src = source(); const s = settings();
  const todaySpend = src.ads.filter(a => a.date === today() && selectedShops().some(x => x.id === a.shopId)).reduce((a, b) => a + b.spend, 0);
  view.innerHTML = header + preamble(days) + `<div id="meta-body"><p>Chargement…</p></div>`;
  bindCommon(view); const rid = app.renderId;
  getReport(range).then(rep => {
    if (rid !== app.renderId) return;
    const m = rep.totals; const metaCost = t.orders ? (t.metaSpend + t.metaFee) / t.orders : null;
    const shops = selectedShops(); const multi = shops.length > 1;
    const sortKey = app.ui.metaSort || 'spend'; const q = (app.ui.metaSearch || '').toLowerCase();
    const sorted = rep.campaigns.filter(c => !q || c.name.toLowerCase().includes(q)).sort((a, b) => sortKey === 'name' ? a.name.localeCompare(b.name, 'fr') : ((b.metrics?.[sortKey] ?? -1) - (a.metrics?.[sortKey] ?? -1)));
    const noConn = !isDemo() && !metaShops().length;
    $('#meta-body', view).innerHTML = `${noConn ? '<div class="notice warning">Aucun compte Meta connecté pour cette sélection : ajoute un compte dans Réglages → Meta Ads.</div>' : ''}
    <div class="hero-metrics">
      <button class="metric metric-interactive" data-href="#/metric/metaSpend" type="button"><div class="metric-head"><span>Dépenses Meta</span>${icon('arrow', 'metric-arrow')}</div><div class="metric-value">${money(t.metaSpend)}</div><div class="metric-bottom"><span class="subtle">+ ${money(t.metaFee)} de frais (${s.metaLocationRate} %) · ${money(t.metaSpend + t.metaFee)} au total</span></div></button>
      <button class="metric metric-interactive" data-href="#/meta-budget" type="button"><div class="metric-head"><span>Budget quotidien actuel</span>${icon('arrow', 'metric-arrow')}</div><div class="metric-value">${rep.empty ? '—' : money(rep.budget.daily)}</div><div class="metric-bottom"><span class="subtle">Configuration actuelle, programmations futures exclues${rep.budget.unknown ? ` · ${rep.budget.unknown} budget(s) inconnu(s)` : ''}${rep.budget.unknownAccounts ? ' · compte(s) inaccessible(s) exclus' : ''}</span></div></button>
      <div class="metric"><div class="metric-head"><span>Dépensé aujourd’hui</span></div><div class="metric-value">${money(todaySpend)}</div><div class="metric-bottom"><span class="subtle">Jour courant, hors frais, dernier import</span></div></div>
    </div>
    <div class="kpi-grid secondary-metrics meta-secondary">${kpiList(m, { orders: t.orders, metaCost }).map(([k, l, v, ty]) => compactKpi({ label: l, value: v, type: ty, sub: k === 'orders' ? 'Source Shopify, toute la boutique' : k === 'metaPerOrder' ? '(Meta + frais) ÷ commandes Shopify' : k === 'reach' && v === null && multi ? 'Non dédupliquée entre comptes' : '' })).join('')}</div>
    <p class="source-note">${icon('info')} <b>Sources :</b> commandes et CA = Shopify ; dépenses et diffusion = Meta (attribution Meta, période sélectionnée).</p>
    <p class="meta-asof">${rep.fetchedAt ? 'Relevé Meta : ' + dateTime(rep.fetchedAt) : ''}${rep.stale ? ' · cache ancien affiché' : ''}${isDemo() ? ' · données fictives' : ''}</p>
    ${formulas()}
    <div class="cards-grid ${multi ? '' : 'single-chart'}">${chartBlock({ id: 'meta-chart', title: 'Dépenses Meta', subtitle: 'Spend API hors frais, une barre par jour.', badge: range.label, open: '#/metric/metaSpend' })}${multi ? `<div class="card"><div class="card-top"><h2>Dépenses par boutique</h2></div>${shops.map((sh, i) => { const v = src.ads.filter(a => a.shopId === sh.id && a.date >= range.start && a.date <= range.end).reduce((x, a) => x + a.spend, 0); return `<div class="expense-breakdown"><span><i style="background:${['#4165dc', '#aab9e9', '#6e7f9c'][i % 3]}"></i>${esc(sh.name)}</span><strong>${money(v)}</strong></div>`; }).join('')}</div>` : ''}</div>
    <div class="card gap"><div class="card-top"><div><h2>Campagnes <span class="badge">${rep.campaigns.length}</span></h2></div><button class="button button-small" id="meta-refresh">${icon('sync')} Actualiser</button></div>
    ${rep.warnings.map(w => `<div class="notice warning">${esc(w)}</div>`).join('')}
    <div class="table-toolbar"><label class="search-field">${icon('search')}<input id="meta-search" placeholder="Rechercher une campagne" value="${esc(app.ui.metaSearch || '')}" aria-label="Rechercher une campagne"></label><select id="meta-sort" aria-label="Tri"><option value="spend" ${sortKey === 'spend' ? 'selected' : ''}>Dépenses décroissantes</option><option value="linkClicks" ${sortKey === 'linkClicks' ? 'selected' : ''}>Clics décroissants</option><option value="ctr" ${sortKey === 'ctr' ? 'selected' : ''}>CTR décroissant</option><option value="name" ${sortKey === 'name' ? 'selected' : ''}>Nom</option></select></div>
    ${entityTable(sorted, 'campaign', rep.empty ? 'Aucun compte Meta connecté.' : 'Aucune campagne sur cette période.')}<p class="table-foot">Résultats et coûts par résultat attribués par Meta. Aucune commande Shopify n’est affectée à une annonce.</p></div>
    <div class="card gap"><div class="card-top"><h2>Dépenses Meta par jour</h2><button class="button button-small" id="meta-export">${icon('download')} Exporter</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Spend Meta API</th><th>Frais Meta</th><th>Total avec frais</th><th>Variation / veille</th><th>Part du spend de la période</th></tr></thead><tbody>${[...days].reverse().map((d, i, arr) => `<tr><td>${esc(dateLabel(d.date))}</td><td>${money(d.metaSpend)}</td><td>${money(d.metaFee)}</td><td>${money(d.metaSpend + d.metaFee)}</td><td>${arr[i + 1] ? money(d.metaSpend - arr[i + 1].metaSpend) : '—'}</td><td>${t.metaSpend > 0 ? pct(d.metaSpend / t.metaSpend * 100) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
    const body$ = $('#meta-body', view); bindHrefs(body$); bindChartPeriods(body$); bindFormulas(body$);
    $('#meta-refresh', body$).onclick = e => { e.target.disabled = true; getReport(range, true).then(() => app.rerender()).catch(err => toast(err.message, { error: true })); };
    const se = $('#meta-search', body$); se.oninput = () => { app.ui.metaSearch = se.value; clearTimeout(se._t); se._t = setTimeout(() => { app.rerender(); setTimeout(() => { const n = $('#meta-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 250); };
    $('#meta-sort', body$).onchange = e => { app.ui.metaSort = e.target.value; app.rerender(); };
    $('#meta-export', body$).onclick = () => downloadCsv(`meta-${range.start}-${range.end}.csv`, [['Date', 'Spend Meta API', 'Frais Meta', 'Total avec frais'], ...days.map(d => [d.date, frNumber(d.metaSpend), frNumber(d.metaFee), frNumber(d.metaSpend + d.metaFee)])].map(r => r.map(csvEscape).join(';')).join('\n'));
    mount($('#meta-chart', body$), chartData(days, [['metaSpend', d => d.metaSpend]]), [{ key: 'metaSpend', label: 'Dépenses Meta', color: '#6092ff', type: 'money' }]);
  }).catch(e => { const b = $('#meta-body', view); if (b) b.innerHTML = `<div class="notice error">${esc(e.message)}</div>`; });
}

// ---------- Heures Meta ----------
export async function loadHourly(chartEl, date, refresh) {
  const stage = $('.chart-stage', chartEl); stage.innerHTML = '<p>Chargement…</p>';
  try {
    const shops = metaShops(); let doc;
    if (isDemo()) doc = demoHourly(date, today(), parisHour());
    else {
      if (!shops.length) throw new Error('Aucun compte Meta connecté.');
      const parts = await Promise.all(shops.map(s => api(`/api/meta-hourly?shopId=${encodeURIComponent(s.id)}&date=${date}${refresh ? '&refresh=1' : ''}`)));
      doc = { date, hours: parts[0].hours.map((h, i) => ({ ...h, spend: h.spend === null ? null : parts.reduce((t, p) => t + (p.hours[i].spend || 0), 0) })), fetchedAt: parts[0].fetchedAt, partial: parts.some(p => p.partial), stale: parts.some(p => p.stale), warnings: parts.flatMap(p => p.warnings || []) };
    }
    chartEl._hours = doc.hours;
    const sub = $('.chart-subtitle', chartEl); sub.textContent = `24 tranches API (hors frais) · relevé ${dateTime(doc.fetchedAt)}${doc.partial ? ' · données partielles' : ''}${doc.stale ? ' · cache ancien' : ''}${isDemo() ? ' · données fictives' : ''}. La somme horaire peut différer du relevé journalier.`;
    mount(chartEl, doc.hours.map(h => ({ date, label: String(h.hour).padStart(2, '0') + 'h' + (h.current ? ' (en cours)' : ''), spend: h.spend })), [{ key: 'spend', label: 'Spend Meta API', color: '#6092ff', type: 'money' }]);
  } catch (e) { stage.innerHTML = `<div class="notice warning">Tranches horaires indisponibles : ${esc(e.message)} Aucune répartition fictive n’est affichée.</div>`; }
}

// ---------- Détail d'une entité ----------
export function renderEntity(view, level, shopId, id) {
  const range = period();
  view.innerHTML = `<div class="detail-top"><button class="button" id="back">${icon('back')} Meta</button>${filtersHtml({ shop: false })}</div><div id="entity-body"><p>Chargement…</p></div>`;
  bindFilters(view);
  $('#back', view).onclick = () => { app.ui.tab = 'meta'; location.hash = '#/dashboard'; };
  const rid = app.renderId;
  getReport(range).then(async rep => {
    if (rid !== app.renderId) return;
    const list = { campaign: rep.campaigns, adset: rep.adsets, ad: rep.ads }[level] || [];
    const e = list.find(x => x.id === id && x.shopId === shopId);
    const b = $('#entity-body', view); if (!b) return;
    if (!e) { b.innerHTML = `<div class="empty-state card"><h2>Élément indisponible</h2><p>Cet élément n’apparaît pas dans le rapport de la période sélectionnée.</p><button class="button" id="retry">Réessayer</button></div>`; $('#retry', b).onclick = () => getReport(range, true).then(() => app.rerender()); return; }
    const parent = level === 'campaign' ? null : rep.campaigns.find(c => c.id === e.campaignId && c.shopId === shopId);
    if (parent) { const bk = $('#back', view); bk.innerHTML = `${icon('back')} Campagne`; bk.onclick = () => { location.hash = `#/meta/campaign/${encodeURIComponent(shopId)}/${encodeURIComponent(parent.id)}`; }; }
    const m = e.metrics || {}; const sel = app.ui.entityMetric || 'spend';
    const kpis = [['spend', 'Dépenses', m.spend, 'money'], ['linkClicks', 'Clics sur lien', m.linkClicks, 'number'], ...kpiList(m, { attributed: true })];
    const children = level === 'campaign' ? rep.ads.filter(a => a.campaignId === e.id && a.shopId === shopId) : level === 'adset' ? rep.ads.filter(a => a.adsetId === e.id && a.shopId === shopId) : [];
    const sets = level === 'campaign' ? rep.adsets.filter(a => a.campaignId === e.id && a.shopId === shopId) : [];
    const thumb = safeCreativeUrl(e.creative?.thumbnail || '');
    b.innerHTML = `<div class="detail-heading"><div><p class="detail-source">${logo('meta')} ${{ campaign: 'Campagne', adset: 'Ensemble de publicités', ad: 'Publicité' }[level]}<span>·</span>${esc(shopName(shopId))}${e.accountName ? ' · ' + esc(e.accountName) : ''}</p><h1>${esc(e.name)}</h1></div>${statusHtml(e)}</div>
    ${isDemo() ? '<div class="notice">Données fictives.</div>' : ''}
    <div class="entity-kpis kpi-grid">${kpis.map(([k, l, v, ty]) => compactKpi({ label: l, value: v, type: ty, data: `data-em="${k}"`, active: k === sel })).join('')}</div>
    ${formulas()}
    <details class="calculation-audit"><summary>Détail du calcul · diffusion Meta</summary><div class="audit-rows">${[['CTR', `${int(m.linkClicks)} clics ÷ ${int(m.impressions)} impressions × 100 = ${pct(m.ctr)}`], ['CPC', `${money(m.spend)} ÷ ${int(m.linkClicks)} = ${money(m.cpc)}`], ['CPM', `${money(m.spend)} ÷ ${int(m.impressions)} × 1 000 = ${money(m.cpm)}`], ['Coût par résultat', `${money(m.spend)} ÷ ${int(m.results)} = ${money(m.costPerResult)}`], ['Coût par panier', `${money(m.spend)} ÷ ${int(m.addToCart)} = ${money(m.costPerAddToCart)}`], ['Hook rate', `${int(m.video3s)} vues 3 s ÷ ${int(m.impressions)} × 100 = ${pct(m.hookRate)}`], ['Body rate', `${int(bodyMode() === '25' ? m.video25 : m.video15s)} ÷ ${int(m.video3s)} × 100 = ${pct(body(m))}`], ['Répétition', `${int(m.impressions)} ÷ ${int(m.reach)} = ${ratio(m.frequency)}`]].map(([k, v]) => `<div><strong>${k}</strong><span>${v}</span></div>`).join('')}</div></details>
    ${level === 'ad' ? `<div class="creative-detail-layout gap"><div class="card creative-preview">${thumb ? `<img class="creative-thumb" src="${esc(thumb)}" alt="Aperçu de la créative">` : `<div class="creative-thumb ${isDemo() ? 'demo' : ''}">${icon(e.creative?.type === 'video' ? 'play' : 'image')}<small>Aperçu indisponible</small></div>`}<div><span class="badge badge-blue">${e.creative?.type === 'video' ? 'Vidéo' : 'Image'}</span><h2>${esc(e.creative?.title || '—')}</h2><p>${esc(e.creative?.body || '')}</p></div></div><div class="card"><h2>Diffusion & vidéo</h2>${[['Couverture', int(m.reach)], ['Fréquence', ratio(m.frequency)], ['Vues vidéo à 3 secondes', int(m.video3s)], ['ThruPlays', int(m.thruplays)], ['Coût par ThruPlay', money(m.costThruplay)]].map(([k, v]) => `<div class="data-row"><span>${k}</span><strong>${v}</strong></div>`).join('')}<details><summary>Définitions</summary><p>ThruPlay = lecture jusqu’à 15 s ou jusqu’à la fin si plus courte. Couverture = personnes uniques touchées (non additionnable entre comptes).</p></details></div></div>` : ''}
    <div class="card detail-chart gap" id="entity-chart"><div class="card-top"><div><h2>${esc(kpis.find(k => k[0] === sel)?.[1] || 'Dépenses')} · par jour</h2><p class="chart-subtitle">Clique une carte ci-dessus pour changer la métrique.</p></div></div><div class="chart-legend"></div><div class="chart-stage"><p>Chargement…</p></div><div class="chart-detail"></div></div>
    ${level === 'ad' ? '<p class="table-foot">Source Meta, attribution Meta ; aucune commande Shopify n’est attribuée à cette publicité.</p>' : `<div class="card gap"><div class="card-top"><h2>Publicités <span class="badge">${children.length}</span></h2></div>${entityTable(children, 'ad', 'Aucune publicité.')}</div>`}
    ${level === 'campaign' ? `<details class="card gap"><summary>Ensembles de publicités (${sets.length})</summary>${entityTable(sets, 'adset', 'Aucun ensemble.')}</details>` : ''}`;
    bindHrefs(b); bindFormulas(b);
    $$('[data-em]', b).forEach(x => x.onclick = () => { app.ui.entityMetric = x.dataset.em; sound('click'); app.rerender(); });
    const chartEl = $('#entity-chart', b);
    try {
      const daily = isDemo() ? demoDaily(e.id, range.start, range.end) : (await api(`/api/meta-daily?shopId=${encodeURIComponent(shopId)}&start=${range.start}&end=${range.end}&level=${level}&id=${encodeURIComponent(e.id)}`)).daily;
      const k = kpis.find(x => x[0] === sel) || kpis[0];
      if (!daily.length) { $('.chart-stage', chartEl).innerHTML = '<div class="chart-empty">Aucune donnée quotidienne pour cette période.</div>'; return; }
      mount(chartEl, daily.map(d => ({ date: d.date, v: k[0] === 'bodyRate' ? body(d) : d[k[0]] ?? null })), [{ key: 'v', label: k[1], color: '#6092ff', type: k[3] }]);
    } catch (err) { $('.chart-stage', chartEl).innerHTML = `<div class="notice warning">Série quotidienne indisponible : ${esc(err.message)}</div>`; }
  }).catch(err => { const b = $('#entity-body', view); if (b) b.innerHTML = `<div class="notice error">${esc(err.message)}</div>`; });
}

// ---------- Budgets publicitaires ----------
export function renderBudget(view) {
  const range = period(); const days = compute(range); const t = summarize(days);
  view.innerHTML = `<div class="detail-top"><button class="button" id="back">${icon('back')} Meta</button>${filtersHtml()}</div><div class="detail-heading"><div><p class="detail-source">${logo('meta')} Meta Ads</p><h1>Budgets publicitaires</h1></div></div><div id="budget-body"><p>Chargement…</p></div>`;
  bindFilters(view); $('#back', view).onclick = () => { app.ui.tab = 'meta'; location.hash = '#/dashboard'; };
  const rid = app.renderId;
  getReport(range).then(rep => {
    if (rid !== app.renderId) return;
    const now = new Date();
    const scheduled = rep.campaigns.filter(c => deliveryState(c, now) === 'SCHEDULED').reduce((s, c) => s + (c.dailyBudget || 0), 0);
    const rows = rep.campaigns.map(c => { const sets = rep.adsets.filter(s => s.campaignId === c.id && s.shopId === c.shopId); const own = c.dailyBudget > 0 || c.lifetimeBudget > 0; return `<tr><td><button class="entity-name" data-href="#/meta/campaign/${encodeURIComponent(c.shopId)}/${encodeURIComponent(c.id)}">${icon('layers')}<span>${esc(c.name)}<small>${esc(shopName(c.shopId))}</small></span></button></td><td>${statusHtml(c)}</td><td>${c.startTime ? dateTime(c.startTime) : '—'}</td><td>${c.dailyBudget ? money(c.dailyBudget) : '—'}</td><td>${c.lifetimeBudget ? money(c.lifetimeBudget) : '—'}</td><td>${money(c.metrics?.spend)}</td></tr>${own ? '' : sets.map(s => `<tr><td class="indented"><button class="entity-name" data-href="#/meta/adset/${encodeURIComponent(s.shopId)}/${encodeURIComponent(s.id)}"><span>${esc(s.name)}</span></button></td><td>${statusHtml(s)}</td><td>${s.startTime ? dateTime(s.startTime) : '—'}</td><td>${s.dailyBudget ? money(s.dailyBudget) : '—'}</td><td>${s.lifetimeBudget ? money(s.lifetimeBudget) : '—'}</td><td>${money(s.metrics?.spend)}</td></tr>`).join('')}`; }).join('');
    $('#budget-body', view).innerHTML = `<div class="hero-metrics"><div class="metric"><div class="metric-head"><span>Budget quotidien en cours maintenant</span></div><div class="metric-value">${rep.empty ? '—' : money(rep.budget.daily)}</div><div class="metric-bottom"><span class="subtle">${rep.budget.lifetime ? `+ ${money(rep.budget.lifetime)} en budgets à durée totale · ` : ''}${rep.budget.unknown ? rep.budget.unknown + ' inconnu(s)' : ''}</span></div></div><div class="metric"><div class="metric-head"><span>Programmé pour plus tard</span></div><div class="metric-value">${money(scheduled)}</div><div class="metric-bottom"><span class="subtle">Budgets quotidiens des campagnes futures</span></div></div><div class="metric"><div class="metric-head"><span>Dépenses réelles de la sélection</span></div><div class="metric-value">${money(t.metaSpend)}</div><div class="metric-bottom"><span class="subtle">${esc(range.label)}, hors frais</span></div></div></div>
    <div class="notice">Un budget observé maintenant n’est pas un budget historique. Budgets à durée totale séparés ; programmations futures exclues du budget en cours.</div>
    <div class="card"><div class="card-top"><h2>Budget par campagne et ensemble</h2></div><div class="table-wrap"><table><thead><tr><th>Campagne / ensemble</th><th>Diffusion actuelle</th><th>Démarrage prévu</th><th>Budget quotidien configuré</th><th>Budget total</th><th>Dépenses sélectionnées</th></tr></thead><tbody>${rows || emptyRow(6, 'Aucune campagne.')}</tbody></table></div></div>
    <div class="card gap"><div class="card-top"><h2>Historique des budgets observés</h2></div><div class="table-wrap"><table><thead><tr><th>Jour</th><th>Boutique</th><th>Budget quotidien constaté</th><th>Heure du relevé</th></tr></thead><tbody>${(rep.budgetHistory || []).map(h => `<tr><td>${esc(dateLabel(h.date))}</td><td>${esc(shopName(h.shop))}</td><td>${money(h.daily)}</td><td>${dateTime(h.observedAt)}</td></tr>`).join('') || emptyRow(4, 'Aucun relevé encore : l’historique se construit à chaque synchronisation, jamais reconstitué à partir de la configuration actuelle.')}</tbody></table></div></div>`;
    bindHrefs($('#budget-body', view));
  }).catch(e => { $('#budget-body', view).innerHTML = `<div class="notice error">${esc(e.message)}</div>`; });
}
