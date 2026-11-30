// Vue d'ensemble (Global / Shopify / Meta) et pages de détail d'indicateur financier.
import { app, $, $$, esc, money, pct, ratio, int, fmt, icon, logo, source, settings, period, compute, computeWithPrevious, alerts, filtersHtml, bindFilters, metricCard, smallMetric, bindHrefs, chartBlock, chartData, mount, bindChartPeriods, auditBlock, downloadCsv, microBox, bindMicro, alertsBanner, partialNotice, emptyRow, openGoalDialog, chartPeriodsHtml, dateLabel, persistUi, sound, today, shopName, isDemo, setPeriod } from '/core.js';
import { summarize, completeness, paymentBreakdown, supplierBreakdown, dayCsv, addDays, enumerateDays, formatDateFr, daysInMonth, cents, csvEscape, frNumber, gridFor } from '/calculations.mjs';
import { PAYMENT_LABELS } from '/payments.mjs';
import { roasModel } from '/roas.mjs';
import { renderMetaTab, loadHourly } from '/meta.js';

const COLORS = ['#4165dc', '#aab9e9', '#6e7f9c', '#c6cfdf', '#e2e7ef'];
export const METRICS = {
  net: { label: 'Chiffre d’affaires net', family: 'global', type: 'money', day: d => d.net, total: t => t.net, src: 'Shopify' },
  costs: { label: 'Dépenses totales', family: 'global', type: 'money', day: d => d.costs, total: t => t.costs, src: 'Shopify + Meta + saisies', down: true },
  profit: { label: 'Bénéfice estimé', family: 'global', type: 'money', day: d => d.profit, total: t => t.profit, src: 'Calcul', signed: true },
  margin: { label: 'Marge nette', family: 'global', type: 'percent', day: d => d.margin, total: t => t.margin, src: 'Calcul' },
  roas: { label: 'ROAS réel', family: 'global', type: 'ratio', day: d => d.roas, total: t => t.roas, src: 'Shopify / Meta' },
  ads: { label: 'Dépenses publicitaires', family: 'global', type: 'money', day: d => d.ads, total: t => t.ads, src: 'Meta + saisies', down: true },
  cpa: { label: 'Coût par commande', family: 'global', type: 'money', day: d => d.cpa, total: t => t.cpa, src: 'Calcul', down: true },
  subs: { label: 'Abonnements', family: 'global', type: 'money', day: d => d.subs, total: t => t.subs, src: 'Saisies', down: true },
  divers: { label: 'Autres dépenses', family: 'global', type: 'money', day: d => d.divers, total: t => t.divers, src: 'Saisies', down: true },
  orders: { label: 'Commandes', family: 'shopify', type: 'number', day: d => d.orders, total: t => t.orders, src: 'Shopify' },
  aov: { label: 'Panier moyen', family: 'shopify', type: 'money', day: d => d.aov, total: t => t.aov, src: 'Shopify' },
  gross: { label: 'Encaissements commandes', family: 'shopify', type: 'money', day: d => d.gross, total: t => t.gross, src: 'Shopify' },
  refunds: { label: 'Remboursements', family: 'shopify', type: 'money', day: d => d.refunds, total: t => t.refunds, src: 'Shopify', down: true },
  units: { label: 'Pièces vendues', family: 'shopify', type: 'number', day: d => d.units, total: t => t.units, src: 'Shopify' },
  cogs: { label: 'Coût produit', family: 'shopify', type: 'money', day: d => d.cogs, total: t => t.cogs, src: 'Grille fournisseur', down: true },
  fees: { label: 'Frais de paiement', family: 'shopify', type: 'money', day: d => d.fees, total: t => t.fees, src: 'Shopify / grille', down: true },
  afterProducts: { label: 'Après produits & paiement', family: 'shopify', type: 'money', day: d => d.net - d.cogs - d.fees, total: t => t.afterProducts, src: 'Calcul' },
  metaSpend: { label: 'Dépenses Meta', family: 'meta', type: 'money', day: d => d.metaSpend, total: t => t.metaSpend, src: 'Meta Ads', down: true },
  metaFee: { label: 'Frais Meta', family: 'meta', type: 'money', day: d => d.metaFee, total: t => t.metaFee, src: 'Calcul', down: true },
  metaPerOrder: { label: 'Coût Meta / commande Shopify', family: 'meta', type: 'money', day: d => d.orders ? (d.metaSpend + d.metaFee) / d.orders : null, total: t => t.metaPerOrder, src: 'Meta / Shopify', down: true },
  microCharges: { label: 'Charges micro · simulation', family: 'global', type: 'money', day: d => d.micro, total: t => t.micro, src: 'Simulation', down: true }
};
const FAMILY_LABEL = { global: 'Global', shopify: 'Shopify', meta: 'Meta' };

function header(tab) {
  const tabs = [['global', 'Global', icon('grid')], ['shopify', 'Shopify', logo('shopify')], ['meta', 'Meta', logo('meta')]];
  return `<div class="dashboard-toolbar"><div style="display:flex;align-items:center;gap:12px"><div class="view-tabs" role="tablist">${tabs.map(([k, l, i]) => `<button class="view-tab ${tab === k ? 'active' : ''}" role="tab" aria-selected="${tab === k}" data-tab="${k}">${i}${l}</button>`).join('')}</div><button class="icon-button sale-sound" id="sale-sound" aria-label="Écouter le son de vente" title="Son de vente">♫</button></div>${filtersHtml()}</div>`;
}
function preamble(days) {
  const src = source(); const reasons = completeness({ days, connections: app.data?.connections || [], mode: src.mode });
  const single = app.ui.shopId !== 'all';
  return `${isDemo() ? '<div class="notice">Mode Démo : données synthétiques de boutiques fictives. Bascule sur « Données réelles » en haut à droite.</div>' : ''}${alertsBanner()}${microBox()}${single ? `<label class="check-label" style="margin:0 0 14px"><input type="checkbox" id="include-global" ${app.ui.includeGlobal ? 'checked' : ''}> Inclure les dépenses et abonnements globaux</label>` : ''}${partialNotice(reasons)}`;
}
function bindCommon(view) {
  $$('[data-tab]', view).forEach(b => b.onclick = () => { app.ui.tab = b.dataset.tab; persistUi(); sound('nav'); app.rerender(); });
  const ig = $('#include-global', view); if (ig) ig.onchange = () => { app.ui.includeGlobal = ig.checked; app.rerender(); };
  const ss = $('#sale-sound', view); if (ss) ss.onclick = () => sound('sale', true);
  bindFilters(view); bindMicro(view); bindHrefs(view); bindChartPeriods(view);
}
function goalCard(t) {
  const s = settings(); const t0 = today(); const start = t0.slice(0, 8) + '01';
  if (!s.goal) return `<div class="card goal-row gap"><div class="goal-title">${icon('target')}<div><h2>Objectif du mois</h2><p>Aucun objectif défini.</p></div></div><div></div><button class="button button-primary" id="goal-edit">Définir un objectif</button></div>`;
  const month = summarize(compute({ start, end: t0 }, { shopId: 'all' }));
  const value = s.goalType === 'profit' ? month.profit : month.net; const elapsed = Number(t0.slice(8)); const projection = value / elapsed * daysInMonth(t0);
  const prog = Math.max(0, Math.min(100, value / s.goal * 100));
  return `<div class="card goal-row gap"><div class="goal-title">${icon('target')}<div><h2>Objectif du mois · ${s.goalType === 'profit' ? 'Bénéfice estimé' : 'Chiffre d’affaires net'}</h2><p>Global, toutes boutiques · du 1er à aujourd’hui</p></div></div><div><div class="progress-label"><span><strong>${money(value)}</strong> sur ${money(s.goal, false)}</span><span>${pct(prog)}</span></div><div class="track"><span style="width:${prog}%"></span></div><p>Projection fin de mois au rythme actuel : ${money(projection)} — objectif commercial, pas un solde bancaire.</p></div><button class="button" id="goal-edit">Modifier</button></div>`;
}
function feeMini(days) {
  const rows = paymentBreakdown(days, source().shops); const t = summarize(days);
  return `<div class="fee-mini">${rows.map(r => `<div><span>${PAYMENT_LABELS[r.method]} <small>${r.count} cmd</small></span><strong>${money(r.fees)} <small>${r.effectiveRate === null ? '—' : pct(r.effectiveRate)}</small></strong></div>`).join('')}<p>${t.feesReal} réel(s) · ${t.feesEstimated} estimé(s) · ${t.unrecognized} non reconnu(s)</p></div>`;
}
function breakdownCard(t, days, kind = 'global') {
  const lines = kind === 'global' ? [['Publicité hors frais Meta', t.metaSpend + t.manualAds, 'ads'], ['Frais Meta', t.metaFee, 'metaFee'], ['Produits & livraison', t.cogs, 'cogs'], ['Frais de paiement', t.fees, 'fees'], ['Abonnements & autres', t.subs + t.divers, 'subs'], ...(settings().microSimulationEnabled ? [['Charges micro · simulation', t.micro, 'microCharges']] : [])] : [['Produits & livraison', t.cogs, 'cogs'], ['Frais de paiement', t.fees, 'fees']];
  const total = lines.reduce((s, l) => s + l[1], 0);
  return `<div class="card"><div class="card-top"><div><h2>${kind === 'global' ? 'Où part mon argent ?' : 'Coûts des ventes'}</h2><span class="subtle">Total des coûts représentés</span></div></div><div class="spend-total">${money(total)}</div><div class="allocation-bar">${lines.map((l, i) => `<span style="width:${total > 0 ? l[1] / total * 100 : 0}%;background:${COLORS[i % 5]}"></span>`).join('')}</div>${lines.map((l, i) => `<button class="expense-breakdown" data-href="#/metric/${l[2]}"><span><i style="background:${COLORS[i % 5]}"></i>${esc(l[0])}</span><strong>${money(l[1])}<small>${total > 0 ? pct(l[1] / total * 100) : '—'}</small></strong></button>${l[2] === 'fees' ? feeMini(days) : ''}`).join('')}${t.cogsUnknown ? `<p class="fee-warning">${t.cogsUnknown} commande(s) au coût produit à renseigner : non comptées.</p>` : ''}</div>`;
}
function dailyTable(days, kind, roasBE) {
  const rows = [...days].reverse();
  if (kind === 'shopify') return `<div class="card gap"><div class="card-top"><div><h2>Ventes Shopify par jour</h2><span class="subtle">Remboursements rattachés à la date des commandes ; encaissements clients distincts des virements bancaires.</span></div><button class="button button-small" id="export-days">${icon('download')} Exporter</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Commandes</th><th>Ventes encaissées</th><th>Remboursements</th><th>CA net</th><th>Pièces</th><th>Coût produit</th><th>Panier moyen</th></tr></thead><tbody>${rows.map(d => `<tr><td><button class="day-link" data-day="${d.date}">${esc(dateLabel(d.date))}</button></td><td>${d.orders}</td><td>${money(d.gross)}</td><td>${money(d.refunds)}</td><td>${money(d.net)}</td><td>${d.unitsUnknown ? `${int(d.units)} <span class="fee-warning">+${d.unitsUnknown} ?</span>` : int(d.units)}</td><td>${money(d.cogs)}${d.cogsUnknown ? ' <span class="fee-warning">partiel</span>' : ''}</td><td>${fmt(d.aov, 'money')}</td></tr>`).join('') || emptyRow(8, 'Aucune vente sur la période.')}</tbody></table></div></div>`;
  return `<div class="card gap"><div class="card-top"><div><h2>Activité par jour</h2><span class="subtle">Plus récent d’abord · frais communs compris</span></div><button class="button button-small" id="export-days">${icon('download')} Exporter</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Commandes</th><th>CA net</th><th>Publicité</th><th>Coût produit</th><th>Autres frais</th><th>Bénéfice estimé</th><th>ROAS</th></tr></thead><tbody>${rows.map(d => `<tr class="${roasBE && d.roas !== null && d.roas < roasBE ? 'low' : ''}"><td><button class="day-link" data-day="${d.date}">${esc(dateLabel(d.date))}</button></td><td>${d.orders}</td><td>${money(d.net)}</td><td>${money(d.ads)}</td><td>${money(d.cogs)}${d.cogsUnknown ? ' <span class="fee-warning">partiel</span>' : ''}</td><td>${money(d.other)}</td><td class="${d.profit >= 0 ? 'positive' : 'negative'}">${money(d.profit)}</td><td>${ratio(d.roas)}</td></tr>`).join('')}</tbody></table></div>${roasBE ? `<p class="table-foot">Lignes surlignées : ROAS sous le seuil break-even calculé (${ratio(roasBE)}).</p>` : ''}</div>`;
}
function calcDetails(t, days) {
  const s = settings();
  return `<details class="calculation-audit gap"><summary>Détail des calculs</summary>
  ${auditBlock('Chiffre d’affaires', [['Encaissé', money(t.gross)], ['− Remboursements', money(t.refunds)], ['= CA net', money(t.net)], ['Commandes retenues', `${t.orders} (payées, hors tests, hors tags exclus, depuis la date de lancement)`]])}
  ${auditBlock('Publicité', [['Spend Meta API (hors frais)', money(t.metaSpend)], [`Frais Meta (${s.metaLocationRate} % par jour, arrondi)`, money(t.metaFee)], ['Publicité saisie', money(t.manualAds)], ['= Publicité', money(t.ads)], ['ROAS réel', `${money(t.net)} ÷ (${money(t.metaSpend)} + ${money(t.manualAds)}) = ${ratio(t.roas)}`]])}
  ${auditBlock('Coûts et bénéfice', [['Coût produit (grille datée)', `${money(t.cogs)}${t.cogsUnknown ? ` — ${t.cogsUnknown} commande(s) au coût inconnu non comptée(s)` : ''}`], ['Frais de paiement', `${money(t.fees)} (${t.feesReal} réels, ${t.feesEstimated} estimés)`], ['Abonnements (prorata journalier)', money(t.subs)], ['Autres dépenses', money(t.divers)], ...(s.microSimulationEnabled ? [[`Charges micro simulées (${s.microSimulationRate} % du CA net)`, money(t.micro)]] : []), ['Dépenses totales', money(t.costs)], ['Bénéfice estimé', `${money(t.net)} − ${money(t.costs)} = ${money(t.profit)}`], ['Marge nette', `${money(t.profit)} ÷ ${money(t.net)} × 100 = ${pct(t.margin)}`]])}
  </details>`;
}
function bindDayLinks(view, days, kind) {
  $$('[data-day]', view).forEach(b => b.onclick = () => { setPeriod('custom', { start: b.dataset.day, end: b.dataset.day }); location.hash = '#/metric/net'; });
  const ex = $('#export-days', view); if (ex) ex.onclick = () => exportDays(days);
}
export function exportDays(days = compute()) { const p = period(); downloadCsv(`commerce-${p.start}-${p.end}.csv`, `# Mode : ${isDemo() ? 'Démo (données fictives)' : 'Données réelles'} · simulation micro ${settings().microSimulationEnabled ? 'active ' + settings().microSimulationRate + ' %' : 'désactivée'}\n` + dayCsv(days, settings())); }

export function renderDashboard(view) {
  const tab = app.ui.tab || 'global';
  if (tab === 'meta') return renderMetaTab(view, { header: header('meta'), preamble, bindCommon });
  const { range, days, totals: t, prev } = computeWithPrevious();
  const spark = k => days.map(METRICS[k].day);
  const src = source();
  const model = roasModel({ state: src.state, orders: src.orders, shops: src.shops, shopId: app.ui.shopId, today: today(), currentRoas: t.roas, mode: src.mode });
  const be = model.thresholds[0].value;
  let html = header(tab) + preamble(days);
  if (tab === 'global') {
    html += `<div class="hero-metrics">${metricCard({ label: 'Chiffre d’affaires net', value: t.net, prev: prev.net, spark: spark('net'), href: '#/metric/net' })}${metricCard({ label: 'Dépenses totales', value: t.costs, prev: prev.costs, spark: spark('costs'), href: '#/metric/costs', goodWhenUp: false })}${metricCard({ label: 'Bénéfice estimé', value: t.profit, prev: prev.profit, spark: spark('profit'), href: '#/metric/profit', profit: true, sub: t.cogsUnknown ? 'indicatif' : '' })}</div>
    <div class="secondary-metrics">${smallMetric({ label: 'Marge nette', value: t.margin, type: 'percent', prev: prev.margin, href: '#/metric/margin' })}${smallMetric({ label: 'ROAS réel', value: t.roas, type: 'ratio', prev: prev.roas, href: '#/metric/roas', sub: be ? `BE ${ratio(be)}` : 'seuil —', cls: be && t.roas !== null ? (t.roas >= be ? 'positive-ish' : '') : '' })}${smallMetric({ label: 'Coût par commande', value: t.cpa, prev: prev.cpa, href: '#/metric/cpa', goodWhenUp: false })}${smallMetric({ label: 'Commandes', value: t.orders, type: 'number', prev: prev.orders, href: '#/metric/orders' })}${smallMetric({ label: 'Panier moyen', value: t.aov, prev: prev.aov, href: '#/metric/aov' })}${smallMetric({ label: 'Dépenses publicitaires', value: t.ads, prev: prev.ads, href: '#/metric/ads', goodWhenUp: false })}</div>
    <div class="cards-grid">${chartBlock({ id: 'main-chart', title: METRICS[app.ui.chartMetric]?.label || 'Chiffre d’affaires net', subtitle: 'Une barre par jour · clique ou utilise les flèches pour lire une journée.', badge: range.label, open: `#/metric/${app.ui.chartMetric}`, switcher: `<div class="segmented" style="margin:0 0 10px;width:max-content">${[['net', 'CA'], ['costs', 'Dépenses'], ['profit', 'Bénéfice']].map(([k, l]) => `<button data-metric="${k}" class="${app.ui.chartMetric === k ? 'active' : ''}">${l}</button>`).join('')}</div>` })}${breakdownCard(t, days)}</div>
    ${goalCard(t)}${calcDetails(t, days)}${dailyTable(days, 'global', be)}`;
  } else {
    html += `<div class="hero-metrics">${metricCard({ label: 'Chiffre d’affaires net', value: t.net, prev: prev.net, spark: spark('net'), href: '#/metric/net' })}${metricCard({ label: 'Commandes', value: t.orders, type: 'number', prev: prev.orders, spark: spark('orders'), href: '#/metric/orders' })}${metricCard({ label: 'Panier moyen', value: t.aov, prev: prev.aov, spark: spark('aov'), href: '#/metric/aov' })}</div>
    <div class="secondary-metrics">${smallMetric({ label: 'Encaissements commandes', value: t.gross, prev: prev.gross, href: '#/metric/gross' })}${smallMetric({ label: 'Remboursements', value: t.refunds, prev: prev.refunds, href: '#/metric/refunds', goodWhenUp: false })}${smallMetric({ label: 'Pièces vendues', value: t.units, type: 'number', prev: prev.units, href: '#/metric/units', sub: t.unitsUnknown ? `+${t.unitsUnknown} cmd ?` : '' })}${smallMetric({ label: 'Coût produit', value: t.cogs, prev: prev.cogs, href: '#/metric/cogs', goodWhenUp: false, sub: t.cogsUnknown ? 'partiel' : '' })}${smallMetric({ label: 'Frais de paiement', value: t.fees, prev: prev.fees, href: '#/metric/fees', goodWhenUp: false })}${smallMetric({ label: 'Après produits & paiement', value: t.afterProducts, prev: prev.afterProducts, href: '#/metric/afterProducts' })}</div>
    <div class="cards-grid">${chartBlock({ id: 'main-chart', title: 'Chiffre d’affaires net', subtitle: 'Ventes Shopify encaissées moins remboursements, par jour.', badge: range.label, open: '#/metric/net' })}${breakdownCard(t, days, 'shopify')}</div>${goalCard(t)}${dailyTable(days, 'shopify')}`;
  }
  view.innerHTML = html;
  bindCommon(view); bindDayLinks(view, days);
  const g = $('#goal-edit', view); if (g) g.onclick = openGoalDialog;
  $$('[data-metric]', view).forEach(b => b.onclick = () => { app.ui.chartMetric = b.dataset.metric; sound('click'); app.rerender(); });
  const key = tab === 'global' ? app.ui.chartMetric || 'net' : 'net'; const m = METRICS[key];
  mount($('#main-chart', view), chartData(days, [[key, m.day]]), [{ key, label: m.label, color: '#6092ff', type: m.type, signed: !!m.signed }]);
}

// ---------- Détail d'un indicateur ----------
function metricMenu(active) {
  const fam = { global: ['net', 'costs', 'profit', 'margin', 'roas', 'ads', 'cpa', 'subs', 'divers', ...(settings().microSimulationEnabled ? ['microCharges'] : [])], shopify: ['orders', 'aov', 'gross', 'refunds', 'units', 'cogs', 'fees', 'afterProducts'], meta: ['metaSpend', 'metaFee', 'metaPerOrder'] };
  const logos = { global: icon('grid'), shopify: logo('shopify'), meta: logo('meta') };
  return `<details class="metric-picker" id="metric-picker"><summary aria-label="Changer d’indicateur">${icon('layers')} Changer d’indicateur ${icon('down')}</summary><div class="metric-menu" role="menu">${Object.entries(fam).map(([f, keys]) => `<div><h3>${logos[f]}${FAMILY_LABEL[f]}</h3>${keys.map(k => `<button role="menuitem" data-metric-go="${k}" class="${k === active ? 'active' : ''}" ${k === active ? 'aria-current="true"' : ''}>${esc(METRICS[k].label)}</button>`).join('')}</div>`).join('')}</div></details>`;
}
function auditFor(key, t, days) {
  const s = settings();
  const map = {
    net: [['Somme encaissée', money(t.gross)], ['− Remboursements (date de la commande)', money(t.refunds)], ['= CA net', money(t.net)]],
    costs: [['Meta hors frais', money(t.metaSpend)], ['+ Publicité manuelle', money(t.manualAds)], ['+ Frais Meta', money(t.metaFee)], ['+ Produits', money(t.cogs)], ['+ Paiement', money(t.fees)], ['+ Abonnements', money(t.subs)], ['+ Autres', money(t.divers)], ...(s.microSimulationEnabled ? [['+ Charges micro simulées', money(t.micro)]] : []), ['= Dépenses totales', money(t.costs)]],
    profit: [['CA net', money(t.net)], ['− Dépenses totales', money(t.costs)], ['= Bénéfice estimé', money(t.profit)], ['Complétude', t.cogsUnknown ? `${t.cogsUnknown} coût(s) produit inconnu(s) : bénéfice possiblement surestimé` : 'Tous les coûts produit connus']],
    margin: [['Calcul', `${money(t.profit)} ÷ ${money(t.net)} × 100`], ['Résultat', t.net > 0 ? pct(t.margin) : 'CA nul : 0 % sur la période']],
    roas: [['Calcul', `${money(t.net)} ÷ (${money(t.metaSpend)} + ${money(t.manualAds)})`], ['Résultat', ratio(t.roas)], ['Note', 'Les frais Meta sont dans les dépenses et les seuils, pas au dénominateur.']],
    aov: [['Calcul', `${money(t.net)} ÷ ${t.orders} commande(s)`], ['Résultat', money(t.aov)], ['Note', 'Panier réel, distinct du panier de planification ROAS.']],
    cpa: [['Calcul', `${money(t.ads)} (publicité complète) ÷ ${t.orders} commande(s) Shopify`], ['Note', 'Dénominateur Shopify, aucune attribution par campagne.']],
    metaFee: [['Règle', `round(spend du jour × ${s.metaLocationRate} %) puis somme`], ['Spend Meta', money(t.metaSpend)], ['Frais Meta', money(t.metaFee)], ['Note', 'Jamais appliqués à la publicité saisie manuellement.']],
    metaPerOrder: [['Calcul', `(${money(t.metaSpend)} + ${money(t.metaFee)}) ÷ ${t.orders} commande(s) Shopify`]],
    fees: [['Règle', 'Frais réels de règlement → frais de transaction → taux × encaissement + fixe, une estimation par commande'], ['Total', money(t.fees)], ['Compteurs', `${t.feesReal} réel(s) · ${t.feesEstimated} estimé(s) · ${t.unrecognized} non reconnu(s) (taux carte)`]],
    cogs: [['Règle', 'Coût du colis pour le nombre de pièces de la commande, selon la grille en vigueur à la date de la commande'], ['Total connu', money(t.cogs)], ['Inconnus', t.cogsUnknown ? `${t.cogsUnknown} commande(s) « À renseigner »` : 'aucun']],
    subs: [['Règle', 'Mensuel : montant EUR ÷ jours du mois ; annuel : ÷ 365 ou 366 ; USD converti au taux validé'], ['Total période', money(t.subs)]],
    microCharges: [['Base', `CA net ${money(t.net)}`], ['Taux', `${s.microSimulationRate} %`], ['Montant', money(t.micro)], ['Note', 'Scénario arithmétique, aucun prélèvement réel.']]
  };
  return map[key] || [['Source', `${METRICS[key].src} · compteur importé, somme des jours`], ['Total', fmt(METRICS[key].total(t), METRICS[key].type)]];
}
function bridge(t) {
  const s = settings(); let left = t.net;
  const rows = [['Publicité hors frais Meta', t.metaSpend + t.manualAds, 'ads'], ['Frais Meta', t.metaFee, 'metaFee'], ['Produits & livraison', t.cogs, 'cogs'], ['Frais de paiement', t.fees, 'fees'], ['Abonnements', t.subs, 'subs'], ['Autres dépenses', t.divers, 'divers'], ...(s.microSimulationEnabled ? [['Charges micro · simulation', t.micro, 'microCharges']] : [])];
  return `<div class="card money-flow gap"><div class="card-top"><div><h2>Du chiffre d’affaires à ce qu’il reste</h2><p>Chaque poste est cliquable. Aucune provision fiscale implicite.</p></div></div><button class="flow-start" data-href="#/metric/net"><span>${logo('shopify')} CA net Shopify</span><strong>${money(t.net)}</strong></button><div class="flow-headers"><span>Poste</span><span>Déduction</span><span>Reste</span></div>${rows.map(([l, v, k]) => { left -= v; return `<button class="flow-row" data-href="#/metric/${k}"><span><b>${esc(l)}</b></span><span class="flow-deduction">− ${money(v)}</span><span class="flow-balance">${money(left)}</span></button>`; }).join('')}<div class="flow-total-cost"><span>Total des coûts</span><b>${money(t.costs)}</b></div><button class="flow-finish ${t.profit < 0 ? 'loss' : ''}" data-href="#/metric/profit"><span><b>Bénéfice estimé</b><small>${t.cogsUnknown ? 'Indicatif : coûts produit incomplets' : 'Tous les coûts connus inclus'}</small></span><strong>${money(t.profit)}</strong></button></div>`;
}
function roasPanel(model) {
  const f = v => (v === null || v === undefined ? '—' : money(v));
  return `<div class="card gap"><div class="card-top"><div><h2>Seuils ROAS calculés</h2><p>Même base que le ROAS réel (spend hors frais). Modèle à volume constant, tous les chiffres viennent de tes paramètres et données.</p></div></div><div class="roas-targets">${model.thresholds.map(x => `<div class="roas-target ${x.reached ? 'reached' : ''}"><span>${esc(x.label)}</span><strong>${x.value ? ratio(x.value) : '—'}</strong><small>${x.value ? `Spend max / commande : ${money(x.spendMax)}` : esc(x.reason || '')}</small><p>${x.value ? (x.reached ? 'Seuil atteint' : `Écart : ${ratio(x.gap)}`) : ''}</p></div>`).join('')}</div>
  ${auditBlock('Détail du calcul · seuils ROAS', [['P · panier de référence', `${f(model.P)} ${settings().roasReferenceAov ? '(manuel)' : '(moyenne observée)'}`], ['C · coût produit moyen, grille actuelle', f(model.C)], ['F · frais de paiement estimés sur P', f(model.F)], ['A_jour · abonnements + autres dépenses / jour', f(model.aDay)], ['Q · commandes / jour', `${model.Q ? model.Q.toFixed(2).replace('.', ',') : '—'} (${model.volumeSource})`], ['A_commande', f(model.aOrder)], ['t · frais Meta', pct(model.t * 100)], ['u · micro simulée', pct(model.u * 100)], ['Mix', `depuis le ${formatDateFr(model.refStart)} · ${model.N} commande(s) sur ${model.nDays} jour(s)`], ['Formule', 'Seuil = P × (1 + t) ÷ [P × (1 − m − u) − C − F − A_commande]']], { note: 'Les coûts inconnus rendent la vue partielle ; seule la simulation micro activée est incluse, sans autre fiscalité.' })}</div>`;
}
function ordersTable(days) {
  const orders = days.flatMap(d => d.orderList).sort((a, b) => b.date.localeCompare(a.date));
  if (!orders.length) return '';
  const badge = o => `<span class="payment-badge ${o.fee?.method === 'PAYPAL' ? 'paypal' : o.fee?.method === 'KLARNA' ? 'klarna' : ''}">${PAYMENT_LABELS[o.fee?.method] || '—'}</span>${o.fee && !o.fee.recognized ? '<span class="fee-warning">Moyen non reconnu · taux carte</span>' : ''}`;
  return `<div class="card gap"><div class="card-top"><div><h2>Commandes de la période</h2><span class="subtle">${orders.length} commande(s) · bénéfice par commande = quote-part égale des frais communs du jour</span></div></div><div class="table-wrap"><table><thead><tr><th>Commande</th><th>Date</th><th>Boutique</th><th>Encaissé</th><th>Remboursé</th><th>Pièces</th><th>Coût produit</th><th>Paiement</th><th>Frais</th><th>Bénéfice estimé</th></tr></thead><tbody>${orders.slice(0, 300).map(o => `<tr><td>${esc(o.name)}</td><td>${esc(dateLabel(o.date))}</td><td>${esc(shopName(o.shopId))}</td><td>${money(o.gross)}</td><td>${money(o.refunds)}</td><td>${o.unitsCount ?? '<span class="fee-warning">?</span>'}</td><td>${o.cogs === null ? '<span class="fee-warning">À renseigner</span>' : money(o.cogs)}</td><td>${badge(o)}</td><td>${o.fee ? money(o.fee.amount) : '—'}<span class="fee-status ${o.fee?.status}">${o.fee?.status === 'real' ? 'réel' : 'estimé'}</span></td><td class="${o.profit === null ? '' : o.profit >= 0 ? 'positive' : 'negative'}">${o.profit === null ? '—' : money(o.profit)}<details class="order-audit"><summary>Détail calcul</summary><p>${money(o.gross)} encaissé − ${money(o.refunds)} remboursé − ${o.cogs === null ? 'coût inconnu' : money(o.cogs)} produit − ${o.fee ? money(o.fee.amount) : '?'} frais${o.micro ? ` − ${money(o.micro)} micro simulée` : ''} − ${money(o.sharedCosts)} quote-part (publicité + abonnements + autres du jour ÷ commandes du jour). Pas d’attribution publicitaire à la commande.</p></details></td></tr>`).join('')}</tbody></table></div>${orders.length > 300 ? '<p class="table-foot">300 premières commandes affichées.</p>' : ''}</div>`;
}
export function renderMetric(view, key) {
  const m = METRICS[key]; if (!m) { location.hash = '#/dashboard'; return; }
  const { range, days, totals: t, prev } = computeWithPrevious();
  const src = source(); const single = range.start === range.end;
  const max = days.reduce((a, d) => (Number.isFinite(m.day(d)) && (a === null || m.day(d) > m.day(a)) ? d : a), null);
  const backTab = m.family === 'meta' ? 'meta' : m.family === 'shopify' ? 'shopify' : 'global';
  const hourly = key === 'metaSpend' && single && (app.ui.hourMode ?? true);
  const sup = key === 'cogs' ? supplierBreakdown(days, src.shops) : null;
  view.innerHTML = `<div class="detail-top"><button class="button" id="back">${icon('back')} ${FAMILY_LABEL[backTab]}</button>${filtersHtml()}</div>
  <div class="detail-heading"><div><p class="detail-source">${backTab === 'global' ? icon('grid') : logo(backTab)} ${esc(m.src)}<span>·</span>${esc(app.ui.shopId === 'all' ? 'Toutes les boutiques' : shopName(app.ui.shopId))}</p><h1>${esc(m.label)}</h1></div>${metricMenu(key)}</div>
  ${isDemo() ? '<div class="notice">Mode Démo : données fictives.</div>' : ''}${microBox()}
  <div class="detail-summary"><div><span>${esc(range.label)}</span><strong class="${m.signed && m.total(t) < 0 ? 'negative' : ''}">${fmt(m.total(t), m.type)}</strong></div><div><span>Période précédente (${days.length} j)</span><strong>${fmt(m.total(prev), m.type)}</strong><small>${formatDateFr(addDays(range.start, -days.length), true)} – ${formatDateFr(addDays(range.start, -1), true)}</small></div><div><span>Maximum journalier</span><strong>${max ? fmt(m.day(max), m.type) : '—'}</strong><small>${max ? esc(dateLabel(max.date)) : ''}</small></div></div>
  ${auditBlock('Détail du calcul', auditFor(key, t, days), { note: 'Valeurs de la période sélectionnée. Les calculs intermédiaires gardent leur précision ; arrondi final au centime.' })}
  ${key === 'roas' ? roasPanel(roasModel({ state: src.state, orders: src.orders, shops: src.shops, shopId: app.ui.shopId, today: today(), currentRoas: t.roas, mode: src.mode })) : ''}
  <div class="card detail-chart gap" id="detail-chart"><div class="card-top"><div><h2>${esc(m.label)}${hourly ? ' · heure par heure' : ''}</h2><p class="chart-subtitle">${hourly ? '24 tranches lues dans l’API Meta (hors frais). Futur = —, heure en cours partielle.' : single ? 'Contexte de 7 jours, jour sélectionné en bleu.' : 'Une barre par jour.'}</p></div>${(() => { const p = `<div class="filters">${key === 'metaSpend' && single ? `<div class="segmented hour-mode"><button data-hour="1" class="${hourly ? 'active' : ''}">Heure par heure</button><button data-hour="0" class="${hourly ? '' : 'active'}">Contexte sur 7 jours</button></div>` : ''}${hourly ? '<button class="button button-small" id="hour-refresh">Actualiser</button><button class="button button-small" id="hour-export">Exporter les heures</button>' : ''}</div>`; return p; })()}</div><div style="display:flex;justify-content:flex-end;margin:-6px 0 8px">${chartPeriodsHtml()}</div><div class="chart-legend"></div><div class="chart-stage"></div><div class="chart-detail"></div></div>
  ${['profit', 'costs'].includes(key) ? bridge(t) : ''}
  ${sup ? `<div class="card gap"><div class="card-top"><div><h2>Vérification fournisseur</h2><span class="subtle">Groupé par boutique, grille et nombre de pièces · factures saisies = trésorerie, pas un nouveau coût</span></div></div><div class="table-wrap"><table><thead><tr><th>Boutique</th><th>Grille du</th><th>Pièces / commande</th><th>Tarif colis</th><th>Commandes</th><th>Pièces à envoyer</th><th>Total attendu</th></tr></thead><tbody>${sup.map(r => `<tr><td>${esc(r.shopName)}</td><td>${r.effective ? formatDateFr(r.effective, true) : '—'}</td><td>${r.pieces ?? '?'}</td><td>${r.price === null ? '<span class="fee-warning">À renseigner</span>' : money(r.price)}</td><td>${r.orders}</td><td>${r.totalPieces ?? '—'}</td><td>${r.total === null ? '—' : money(r.total)}</td></tr>`).join('') || emptyRow(7, 'Aucune commande.')}</tbody><tfoot><tr><td>Total</td><td></td><td></td><td></td><td>${sup.reduce((s, r) => s + r.orders, 0)}</td><td>${sup.reduce((s, r) => s + (r.totalPieces || 0), 0)}</td><td>${money(sup.reduce((s, r) => s + (r.total || 0), 0))}</td></tr></tfoot></table></div></div>` : ''}
  <div class="card gap"><div class="card-top"><div><h2>Détail par jour</h2></div><button class="button button-small" id="export-metric">${icon('download')} Exporter</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>${esc(m.label)}</th><th>Variation / veille</th></tr></thead><tbody>${[...days].reverse().map((d, i, arr) => { const v = m.day(d), p = arr[i + 1] ? m.day(arr[i + 1]) : null; return `<tr><td>${esc(dateLabel(d.date))}</td><td>${fmt(v, m.type)}</td><td>${Number.isFinite(v) && Number.isFinite(p) ? fmt(v - p, m.type === 'percent' ? 'percent' : m.type) : '—'}</td></tr>`; }).join('')}</tbody></table></div><p class="table-foot">Source : ${esc(m.src)}. ${m.type === 'money' ? 'Montants en EUR, arrondis au centime à l’affichage.' : ''}</p></div>
  ${['net', 'orders', 'aov', 'gross', 'refunds', 'units', 'cogs', 'fees', 'profit', 'afterProducts'].includes(key) ? ordersTable(days) : ''}`;
  bindFilters(view); bindMicro(view); bindHrefs(view); bindChartPeriods(view);
  $('#back', view).onclick = () => { app.ui.tab = backTab; persistUi(); location.hash = '#/dashboard'; };
  const picker = $('#metric-picker', view);
  $$('[data-metric-go]', view).forEach(b => b.onclick = () => { picker.open = false; sound('nav'); location.hash = '#/metric/' + b.dataset.metricGo; });
  picker.addEventListener('keydown', e => { if (e.key === 'Escape') { picker.open = false; picker.querySelector('summary').focus(); } });
  $('#export-metric', view).onclick = () => downloadCsv(`commerce-${key}-${range.start}-${range.end}.csv`, [['Date', m.label], ...days.map(d => [d.date, m.type === 'money' ? frNumber(m.day(d)) : m.day(d) === null ? '' : String(cents(m.day(d))).replace('.', ',')])].map(r => r.map(csvEscape).join(';')).join('\n'));
  $$('[data-hour]', view).forEach(b => b.onclick = () => { app.ui.hourMode = b.dataset.hour === '1'; app.rerender(); });
  const chartEl = $('#detail-chart', view);
  if (hourly) loadHourly(chartEl, range.start, false);
  else mount(chartEl, chartData(days, [[key, m.day]]), [{ key, label: m.label, color: '#6092ff', type: m.type, signed: !!m.signed }]);
  const hr = $('#hour-refresh', view); if (hr) hr.onclick = () => loadHourly(chartEl, range.start, true);
  const he = $('#hour-export', view); if (he) he.onclick = () => { const h = chartEl._hours || []; downloadCsv(`meta-heures-${range.start}.csv`, [['Heure', 'Spend Meta API'], ...h.map(x => [String(x.hour).padStart(2, '0') + ':00', x.spend === null ? '' : frNumber(x.spend)])].map(r => r.join(';')).join('\n')); };
}
