// Cœur de l'interface : état, API, formats, filtres partagés, composants communs.
import { icon, logo } from '/icons.js';
import { formatValue, mountChart } from '/chart.js';
import { todayParis, periodRange, previousPeriod, buildDays, summarize, pctDelta, relativeDateLabel, formatDateFr, addDays, daysBetween, isIsoDate, enumerateDays, DEFAULT_SETTINGS } from '/calculations.mjs';
import { alertsForDay } from '/subscriptions.mjs';
import { buildDemo } from '/demo.js';

export { icon, logo, formatValue, mountChart };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (v, precise = true) => formatValue(v, 'money', precise);
export const pct = v => formatValue(v, 'percent');
export const ratio = v => formatValue(v, 'ratio');
export const int = v => formatValue(v, 'number');
export const fmt = (v, type) => formatValue(v, type);
export const dateLabel = d => relativeDateLabel(d, todayParis());
export const dateTime = iso => iso ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(iso)) : '—';
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const app = { state: null, data: null, demo: null, ui: { tab: 'global', period: '7d', shopId: 'all', customStart: null, customEnd: null, includeGlobal: false, chartMetric: 'net' }, cleanups: [], metaCache: new Map(), rerender: () => {}, knownOrders: null };
try { Object.assign(app.ui, JSON.parse(sessionStorage.getItem('commerce-ui') || '{}')); } catch {}
export function persistUi() { try { const { tab, period, shopId, customStart, customEnd } = app.ui; sessionStorage.setItem('commerce-ui', JSON.stringify({ tab, period, shopId, customStart, customEnd })); } catch {} }

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch {}
  if (!res.ok) throw new Error(json?.error || `Erreur ${res.status}`);
  return json;
}
export const today = () => todayParis();
export const isDemo = () => app.state?.mode === 'demo';
export function source() {
  const st = app.state; const mode = st.mode;
  if (mode === 'demo') { if (!app.demo || app.demo.today !== today()) app.demo = { ...buildDemo(today()), today: today() };
    return { mode, shops: app.demo.shops, orders: app.demo.orders, ads: app.demo.ads, state: { ...st, shops: app.demo.shops, expenses: [...app.demo.expenses, ...st.expenses], subs: [...app.demo.subs, ...st.subs] } }; }
  return { mode, shops: st.shops, orders: app.data?.orders || [], ads: app.data?.ads || [], state: st };
}
export const shopName = id => id === 'Global' ? 'Global' : (source().shops.find(s => s.id === id)?.name || id);
export const settings = () => ({ ...DEFAULT_SETTINGS, ...app.state.settings });
export function period() {
  const shops = source().shops.map(s => s.id);
  if (app.ui.shopId !== 'all' && !shops.includes(app.ui.shopId)) app.ui.shopId = 'all';
  return periodRange(app.ui.period, today(), { start: app.ui.customStart, end: app.ui.customEnd });
}
export function compute(range = period(), extra = {}) {
  const src = source();
  return buildDays({ state: src.state, shops: src.shops, orders: src.orders, ads: src.ads, start: range.start, end: range.end, shopId: extra.shopId ?? app.ui.shopId, includeGlobal: extra.includeGlobal ?? app.ui.includeGlobal, mode: src.mode });
}
export function computeWithPrevious(range = period()) {
  const days = compute(range); const prevR = previousPeriod(range.start, range.end); const prevDays = compute(prevR);
  return { range, days, totals: summarize(days), prevRange: prevR, prevDays, prev: summarize(prevDays) };
}
export function alerts() { const src = source(); return alertsForDay(src.state, today(), src.mode); }

export async function saveState(mutate, { silent = false } = {}) {
  const next = structuredClone(app.state); mutate(next);
  await api('/api/state', { method: 'PUT', body: next });
  app.state = await api('/api/state');
  if (!silent) app.rerender();
}
export async function reloadData() { app.data = await api('/api/data'); detectNewOrders(); }

// ---------- Toasts ----------
let toastTimer;
export function toast(message, { error = false, undo = null, ms = 4000 } = {}) {
  const t = $('#toast'); t.replaceChildren(document.createTextNode(message)); t.className = 'toast' + (error ? ' error' : ''); t.hidden = false;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Annuler'; b.onclick = () => { t.hidden = true; undo(); }; t.append(b); ms = 10000; }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  sound(error ? 'error' : 'success');
}
export async function guard(button, fn) {
  if (button?.dataset.busy) return; if (button) { button.dataset.busy = '1'; button.disabled = true; }
  try { return await fn(); } catch (e) { toast(e.message, { error: true }); } finally { if (button) { delete button.dataset.busy; button.disabled = false; } }
}

// ---------- Sons (Web Audio, synthétiques) ----------
let ctx = null;
export const soundsOn = () => { try { return localStorage.getItem('commerce-sounds') === '1'; } catch { return false; } };
export function setSounds(on) { try { localStorage.setItem('commerce-sounds', on ? '1' : '0'); } catch {} }
export function sound(kind, force = false) {
  if (!force && !soundsOn()) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const notes = { click: [[880, 0.03]], nav: [[660, 0.04]], open: [[520, 0.05], [780, 0.05]], success: [[660, 0.06], [990, 0.09]], error: [[300, 0.12]], sale: [[784, 0.12], [988, 0.12], [1319, 0.28]] }[kind] || [[600, 0.04]];
    let t = ctx.currentTime;
    for (const [f, d] of notes) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = kind === 'sale' ? 'triangle' : 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'sale' ? 0.18 : 0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d + 0.02); t += d * 0.8; }
  } catch {}
}
function detectNewOrders() {
  const ids = new Set((app.data?.orders || []).map(o => o.shopId + o.id));
  if (app.knownOrders && [...ids].some(id => !app.knownOrders.has(id))) sound('sale');
  app.knownOrders = ids;
}

// ---------- Filtres ----------
export function filtersHtml({ shop = true, periodPicker = true } = {}) {
  const shops = source().shops; const p = period();
  return `<div class="filters">${shop ? `<label class="sr-only" for="shop-filter">Boutique</label><select id="shop-filter" aria-label="Boutique"><option value="all">Toutes les boutiques</option>${shops.map(s => `<option value="${esc(s.id)}" ${app.ui.shopId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}${periodPicker ? `<button class="button period-trigger" id="period-open" aria-label="Choisir la période">${icon('calendar')}<span>${esc(p.label)}</span></button>` : ''}</div>`;
}
export function bindFilters(root = document) {
  const sel = $('#shop-filter', root); if (sel) sel.onchange = () => { app.ui.shopId = sel.value; persistUi(); sound('click'); app.rerender(); };
  const po = $('#period-open', root); if (po) po.onclick = () => openPeriodDialog();
}
export function setPeriod(key, custom) { app.ui.period = key; if (custom) { app.ui.customStart = custom.start; app.ui.customEnd = custom.end; } persistUi(); app.rerender(); }
export const chartPeriodsHtml = () => { const keys = [['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['7d', '7j'], ['10d', '10j'], ['15d', '15j'], ['30d', '30j']]; return `<div class="chart-periods" role="group" aria-label="Raccourcis de période">${keys.map(([k, l]) => `<button type="button" data-period="${k}" class="${app.ui.period === k ? 'active' : ''}">${l}</button>`).join('')}</div>`; };
export function bindChartPeriods(root) { $$('[data-period]', root).forEach(b => b.onclick = () => { sound('click'); setPeriod(b.dataset.period); }); }

// ---------- Dialogue période ----------
let calMonth = null, pick = null;
export function openPeriodDialog() {
  const dlg = $('#period-dialog'); const p = period(); pick = { start: p.start, end: p.end }; calMonth = addDays(p.end.slice(0, 8) + '01', -1).slice(0, 8) + '01';
  const presets = [['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['before', 'Avant-hier'], ['7d', '7 derniers jours'], ['30d', '30 derniers jours'], ['month', 'Ce mois'], ['lastMonth', 'Mois dernier']];
  $('#period-presets').innerHTML = presets.map(([k, l]) => `<button type="button" data-preset="${k}" class="${app.ui.period === k ? 'active' : ''}">${l}</button>`).join('');
  $$('#period-presets button').forEach(b => b.onclick = () => { const r = periodRange(b.dataset.preset, today()); pick = { start: r.start, end: r.end, preset: b.dataset.preset }; $$('#period-presets button').forEach(x => x.classList.toggle('active', x === b)); drawCalendars(); });
  drawCalendars(); dlg.showModal(); sound('open');
}
function drawCalendars() {
  const t = today(); $('#period-start').value = pick.start; $('#period-end').value = pick.end; $('#period-start').max = $('#period-end').max = t;
  const months = [calMonth, addDays(calMonth, 40).slice(0, 8) + '01'];
  $('#period-calendars').innerHTML = months.map(m => {
    const first = m, wd = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7; const last = addDays(addDays(m, 40).slice(0, 8) + '01', -1);
    const days = enumerateDays(first, last);
    return `<div class="month-calendar"><h3>${new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + 'T12:00:00Z'))}</h3><div class="week-labels">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}</div><div class="month-days">${'<span></span>'.repeat(wd)}${days.map(d => `<button type="button" data-day="${d}" ${d > t ? 'disabled' : ''} class="${[d === pick.start || d === pick.end ? 'selected' : '', d > pick.start && d < pick.end ? 'in-range' : '', d === t ? 'today' : ''].join(' ')}">${Number(d.slice(8))}</button>`).join('')}</div></div>`;
  }).join('');
  $$('#period-calendars [data-day]').forEach(b => b.onclick = () => { const d = b.dataset.day; if (!pick.clicking) { pick = { start: d, end: d, clicking: true }; } else { pick = d < pick.start ? { start: d, end: pick.start } : { start: pick.start, end: d }; } $$('#period-presets button').forEach(x => x.classList.remove('active')); drawCalendars(); });
  const n = daysBetween(pick.start, pick.end) + 1; $('#period-summary').textContent = pick.start === pick.end ? relativeDateLabel(pick.start, t) : `${formatDateFr(pick.start)} → ${formatDateFr(pick.end)} · ${n} jours`;
}
export function initPeriodDialog() {
  const dlg = $('#period-dialog');
  $('#close-period').onclick = $('#cancel-period').onclick = () => dlg.close();
  $('#previous-month').onclick = () => { calMonth = addDays(calMonth, -1).slice(0, 8) + '01'; drawCalendars(); };
  $('#next-month').onclick = () => { calMonth = addDays(calMonth, 32).slice(0, 8) + '01'; drawCalendars(); };
  for (const id of ['period-start', 'period-end']) $('#' + id).onchange = () => { const s = $('#period-start').value, e = $('#period-end').value; if (isIsoDate(s) && isIsoDate(e)) { pick = s <= e ? { start: s, end: e } : { start: e, end: s }; drawCalendars(); } };
  $('#apply-period').onclick = () => {
    const t = today(); if (pick.end > t) return toast('Date future impossible.', { error: true });
    if (daysBetween(pick.start, pick.end) > 730) return toast('730 jours maximum.', { error: true });
    dlg.close(); if (pick.preset) setPeriod(pick.preset); else setPeriod('custom', pick);
  };
  $('#close-goal').onclick = () => $('#goal-dialog').close();
  $('#goal-form').onsubmit = async e => { e.preventDefault(); const amount = Number($('#goal-amount').value); if (!(amount >= 1)) return toast('Objectif invalide.', { error: true }); await guard(e.submitter, async () => { await saveState(s => { s.settings.goal = amount; s.settings.goalType = $('#goal-type').value; }); $('#goal-dialog').close(); toast('Objectif enregistré.'); }); };
  $('#close-help').onclick = () => $('#help-dialog').close();
}
export function openGoalDialog() { const s = settings(); $('#goal-type').value = s.goalType || 'ca'; $('#goal-amount').value = s.goal || ''; $('#goal-dialog').showModal(); }

// ---------- Composants ----------
export function sparkline(values) {
  const v = values.map(x => (Number.isFinite(x) ? x : null)); const nums = v.filter(x => x !== null); if (nums.length < 2) return '';
  const min = Math.min(...nums), max = Math.max(...nums), span = max - min || 1;
  const pts = v.map((x, i) => x === null ? null : `${(i / (v.length - 1) * 66 + 1).toFixed(1)},${(20 - (x - min) / span * 18).toFixed(1)}`).filter(Boolean).join(' ');
  return `<svg class="sparkline" viewBox="0 0 68 22" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
export function deltaHtml(cur, prev, { goodWhenUp = true } = {}) {
  const d = pctDelta(cur, prev); if (d === null) return '<span class="delta muted-value">—</span>';
  const good = goodWhenUp ? d >= 0 : d <= 0;
  return `<span class="delta ${good ? '' : 'bad'}">${d >= 0 ? '+' : ''}${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(d)} %</span>`;
}
export function metricCard({ key, label, value, type = 'money', prev, spark = [], profit = false, sub = '', goodWhenUp = true, href }) {
  const tag = href ? 'button' : 'div';
  return `<${tag} class="metric ${href ? 'metric-interactive' : ''} ${profit ? 'metric-profit' : ''}" ${href ? `data-href="${href}" type="button"` : ''}><div class="metric-head"><span>${esc(label)}</span>${href ? icon('arrow', 'metric-arrow') : ''}</div><div class="metric-value ${profit && value < 0 ? 'negative' : ''}">${fmt(value, type)}</div><div class="metric-bottom"><span>${prev !== undefined ? deltaHtml(value, prev, { goodWhenUp }) + '<span class="subtle">vs période précédente</span>' : ''}${sub ? `<span class="subtle">${sub}</span>` : ''}</span>${sparkline(spark)}</div></${tag}>`;
}
export function smallMetric({ label, value, type = 'money', prev, href, sub = '', goodWhenUp = true, cls = '' }) {
  const tag = href ? 'button' : 'div';
  return `<${tag} class="small-metric ${href ? 'metric-interactive' : ''} ${cls}" ${href ? `data-href="${href}" type="button"` : ''}><div class="metric-head"><span>${esc(label)}</span>${href ? icon('arrow', 'metric-arrow') : ''}</div><div class="metric-value">${fmt(value, type)}</div><div class="metric-bottom"><span>${prev !== undefined ? deltaHtml(value, prev, { goodWhenUp }) : ''}${sub ? `<span class="subtle">${sub}</span>` : ''}</span></div></${tag}>`;
}
export function compactKpi({ label, value, type = 'money', sub = '', href, data = '', active = false }) {
  const tag = href || data ? 'button' : 'div';
  return `<${tag} class="compact-kpi ${active ? 'active' : ''}" ${href ? `data-href="${href}"` : ''} ${data} ${tag === 'button' ? 'type="button"' : ''}><span>${esc(label)}</span><strong>${fmt(value, type)}</strong><small>${sub}</small></${tag}>`;
}
export function bindHrefs(root) { $$('[data-href]', root).forEach(el => el.addEventListener('click', () => { sound('open'); location.hash = el.dataset.href; })); }
export function chartBlock({ id, title, subtitle = '', badge = '', detail = true, open = '', switcher = '', extraClass = '' }) {
  return `<div class="chart-shell ${extraClass}"><div class="card chart-card ${detail ? '' : ''}" id="${id}"><div class="card-top"><div><h2>${esc(title)}</h2><p class="chart-subtitle">${subtitle}</p></div><div class="filters">${badge ? `<span class="chart-period-badge">${esc(badge)}</span>` : ''}${chartPeriodsHtml()}</div></div>${switcher}<div class="chart-legend"></div><div class="chart-stage"></div><div class="chart-detail"></div>${open ? `<button class="chart-open" data-href="${open}" type="button">Ouvrir le détail ${icon('arrow')}</button>` : ''}</div></div>`;
}
export function chartData(days, keys, { singleContext = true } = {}) {
  // Une seule journée : contexte de 7 jours, jour choisi en bleu.
  if (days.length === 1 && singleContext) {
    const d = days[0].date; const ctxDays = compute({ start: addDays(d, -6), end: d });
    return ctxDays.map(x => ({ date: x.date, selected: x.date === d, ...Object.fromEntries(keys.map(([k, f]) => [k, f(x)])) }));
  }
  return days.map(x => ({ date: x.date, ...Object.fromEntries(keys.map(([k, f]) => [k, f(x)])) }));
}
export function mount(rootEl, data, series) { const c = mountChart(rootEl, data, series); app.cleanups.push(c); return c; }
export function auditBlock(title, rows, { open = false, note = '' } = {}) {
  return `<details class="calculation-audit" ${open ? 'open' : ''}><summary>${esc(title)}</summary>${note ? `<p>${note}</p>` : ''}<div class="audit-rows">${rows.map(([k, v]) => `<div><strong>${esc(k)}</strong><span>${v}</span></div>`).join('')}</div></details>`;
}
export function downloadCsv(name, text) {
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function microBox() {
  const s = settings();
  return `<label class="notice check-label" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px"><span class="check-label"><input type="checkbox" id="micro-toggle" ${s.microSimulationEnabled ? 'checked' : ''}> <b>Simuler les charges micro-entreprise · ${esc(String(s.microSimulationRate).replace('.', ','))} % du CA net Shopify</b></span><span class="subtle">${s.microSimulationEnabled ? 'Simulation active : déduite du bénéfice, des marges et des seuils ROAS.' : 'Simulation désactivée.'} Taux modifiable dans Réglages · aucun mouvement bancaire ajouté.</span></label>`;
}
export function bindMicro(root) { const c = $('#micro-toggle', root); if (c) c.onchange = () => guard(null, async () => { await saveState(s => { s.settings.microSimulationEnabled = c.checked; }); sound('click'); }); }
export function alertsBanner(a = alerts()) {
  if (!a.alerts.length) return '';
  const insufficient = a.missing > 0;
  return `<div class="subscription-alerts ${insufficient ? 'insufficient' : ''}"><div class="card-top" style="margin:0"><h2>Prélèvements à surveiller</h2><a href="#/subs" class="link-button">Voir les abonnements →</a></div>${a.alerts.map(x => `<p>${esc(x.text).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
}
export function partialNotice(reasons) {
  if (!reasons.length) return '';
  return `<div class="notice warning"><b>Vue partielle — bénéfice indicatif.</b> ${esc(reasons.join(' · '))}.</div>`;
}
export function emptyRow(cols, text) { return `<tr><td class="empty" colspan="${cols}">${esc(text)}</td></tr>`; }
export function shopOptions(selected, { global = true } = {}) {
  return `${global ? `<option value="Global" ${selected === 'Global' ? 'selected' : ''}>Global · tous les shops</option>` : ''}${source().shops.map(s => `<option value="${esc(s.id)}" ${selected === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}`;
}
