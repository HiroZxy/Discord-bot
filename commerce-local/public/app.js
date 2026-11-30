// Orchestration : routes, coquille, synchronisation, aide.
import { app, $, $$, esc, icon, api, reloadData, toast, sound, soundsOn, setSounds, initPeriodDialog, saveState, dateTime, alerts, today, guard, isDemo } from '/core.js';
import { renderDashboard, renderMetric, exportDays } from '/dashboard.js';
import { renderEntity, renderBudget } from '/meta.js';
import { renderCash, renderExpenses, renderSubs, renderSettings } from '/pages.js';

const TITLES = { dashboard: 'Vue d’ensemble', cash: 'Trésorerie', expenses: 'Dépenses', subs: 'Abonnements', settings: 'Réglages' };
const HELP = {
  shopify: `<ol><li>Ouvre le <b>Dev Dashboard Shopify</b>, choisis ton organisation et crée une application pour ton propre usage (nom neutre, ex. « Commerce — Suivi »).</li><li>Configure une version avec les accès <code>read_orders</code>, <code>read_shopify_payments_accounts</code>, <code>read_shopify_payments_payouts</code> (et <code>read_all_orders</code> si tu veux plus de 60 jours d’historique, avec son approbation).</li><li>Publie/active la version puis installe l’app sur ta boutique. Après un changement de permissions : ouvre l’app depuis <b>Applications</b> dans l’admin Shopify et approuve <b>Mettre à jour</b>.</li><li>Ici : domaine interne <code>xxx.myshopify.com</code>, mode « Client ID + Client secret », colle les deux valeurs de l’app, puis <b>Tester et enregistrer</b>. Rien n’est à copier dans un chat.</li></ol><p>Références : shopify.dev → access scopes, client credentials grant.</p>`,
  meta: `<ol><li>Meta for Developers : crée une app, cas d’usage « Créer et gérer des publicités avec l’API Marketing » (Commerce n’écrit jamais dans tes campagnes).</li><li>Rattache l’app à ton portefeuille business et crée un <b>utilisateur système</b> (rôle Employé).</li><li>Affecte-lui le compte publicitaire avec <b>Afficher les performances</b> uniquement, et l’app.</li><li>Génère un token pour l’app avec la permission <code>ads_read</code> seulement.</li><li>Ici : ID numérique du compte (avec ou sans act_) + token, <b>Tester et enregistrer</b>, puis Synchroniser. Le compte doit être en EUR et fuseau Europe/Paris.</li><li>Pour un autre compte de la même boutique : ajoute son ID dans le même bloc, sans créer de boutique.</li></ol>`
};

function contextStrip() {
  const live = app.state.mode === 'live';
  const last = (app.data?.connections || []).map(c => c.lastSync).filter(Boolean).sort().at(-1);
  $('#context-strip').innerHTML = `<button class="mode-control" id="mode-toggle" title="Basculer entre Démo et Données réelles"><i></i>${live ? 'Données réelles' : 'Démo'} ${icon('repeat')}</button><span class="subtle last-sync">${last ? 'Sync ' + dateTime(last) : live ? 'Jamais synchronisé' : 'Données fictives'}</span>`;
  $('#mode-toggle').onclick = () => guard(null, async () => { await saveState(s => { s.mode = s.mode === 'live' ? 'demo' : 'live'; }, { silent: true }); app.metaCache.clear(); toast(app.state.mode === 'live' ? 'Données réelles' : 'Mode Démo : données fictives'); render(); });
  const n = alerts().alerts.filter(a => a.days === 0).length;
  const subsBtn = $('nav button[data-page="subs"]');
  let badge = $('.subscription-badge', subsBtn); if (!badge) { badge = document.createElement('span'); badge.className = 'subscription-badge'; subsBtn.append(badge); }
  badge.textContent = n; badge.hidden = !n;
}
function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/').map(decodeURIComponent);
  return parts;
}
export function render() {
  for (const c of app.cleanups.splice(0)) try { c(); } catch {}
  app.renderId = (app.renderId || 0) + 1;
  const [page, a, b, c] = route(); const view = $('#view');
  const navKey = TITLES[page] ? page : ['metric', 'meta', 'meta-budget'].includes(page) ? 'dashboard' : 'dashboard';
  $$('nav button[data-page]').forEach(btn => { const on = btn.dataset.page === navKey; btn.classList.toggle('active', on); on ? btn.setAttribute('aria-current', 'page') : btn.removeAttribute('aria-current'); });
  $('#breadcrumb').textContent = page === 'metric' ? 'Vue d’ensemble · Détail' : page === 'meta' ? 'Vue d’ensemble · Meta' : page === 'meta-budget' ? 'Vue d’ensemble · Budgets' : TITLES[page] || 'Vue d’ensemble';
  contextStrip();
  try {
    if (page === 'help') { location.hash = '#/settings'; $('#help-content').innerHTML = HELP[a] || ''; $('#help-dialog').showModal(); return; }
    if (page === 'metric') return renderMetric(view, a);
    if (page === 'meta' && ['campaign', 'adset', 'ad'].includes(a)) return renderEntity(view, a, b, c);
    if (page === 'meta-budget') return renderBudget(view);
    ({ dashboard: renderDashboard, cash: renderCash, expenses: renderExpenses, subs: renderSubs, settings: renderSettings }[page] || renderDashboard)(view);
  } catch (e) { console.error(e); view.innerHTML = `<div class="notice error">Affichage impossible : ${esc(e.message)}</div>`; }
}
app.rerender = render;

async function sync(button) {
  if (isDemo()) { toast('Mode Démo : rien à synchroniser.'); return; }
  const btn = button || $('#sync');
  if (btn.dataset.busy) return; btn.dataset.busy = '1'; btn.disabled = true; btn.innerHTML = `${icon('sync', 'spinning')}<span>Synchronisation…</span>`;
  try {
    const r = await api('/api/sync', { method: 'POST', body: { shopId: 'all' } });
    if (r.busy) toast('Synchronisation déjà en cours.');
    else { const errs = r.results.filter(x => !x.ok); toast(r.results.length ? (errs.length ? `Synchronisation partielle : ${errs.map(e => e.error).join(' · ')}` : 'Données synchronisées.') : 'Aucune connexion configurée : ajoute tes accès dans Réglages.', { error: errs.length > 0 }); }
    app.metaCache.clear(); await reloadData(); render();
  } catch (e) { toast(e.message, { error: true }); }
  finally { delete btn.dataset.busy; btn.disabled = false; btn.innerHTML = '<span>Synchroniser</span>'; }
}

async function init() {
  $$('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  $('#sync').innerHTML = '<span>Synchroniser</span>';
  initPeriodDialog();
  $$('nav button[data-page]').forEach(b => b.onclick = () => { sound('nav'); location.hash = '#/' + b.dataset.page; });
  const st = $('#sound-toggle'); const syncSound = () => { st.setAttribute('aria-pressed', String(soundsOn())); st.title = soundsOn() ? 'Couper les sons' : 'Activer les sons discrets'; }; syncSound();
  st.onclick = () => { setSounds(!soundsOn()); syncSound(); sound('click', true); };
  $('#export').onclick = () => exportDays();
  $('#sync').onclick = () => sync();
  window.addEventListener('hashchange', () => { render(); window.scrollTo({ top: 0 }); });
  try { app.state = await api('/api/state'); await reloadData(); }
  catch (e) { $('#view').innerHTML = `<div class="notice error">Serveur Commerce injoignable : ${esc(e.message)}. Lance « Ouvrir Commerce » sur l’ordinateur.</div>`; return; }
  render();
  if (app.state.mode === 'live' && app.data.connections.length) sync();
  setInterval(() => { if (app.state.mode === 'live' && app.data.connections.length && !document.querySelector('dialog[open]')) sync(); }, 3600000);
  let lastDay = today();
  setInterval(() => { const d = today(); if (d !== lastDay && !document.querySelector('dialog[open]') && !document.activeElement?.closest('form')) { lastDay = d; app.metaCache.clear(); render(); } }, 60000);
}
init();
