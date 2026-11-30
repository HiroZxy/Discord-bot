// Vérification des rappels d'abonnements : après 9 h (Paris), alertes live du jour, dédoublonnage par bail SQLite.
import { todayParis, parisHour } from './calculations.mjs';
import { alertsForDay } from './subscriptions.mjs';
export async function runNotificationCheck(store, { now = new Date(), send } = {}) {
  if (parisHour(now) < 9) return { skipped: 'before9' };
  const state = store.getState();
  if (state.settings?.telegramEnabled === false) return { skipped: 'disabled' };
  const cred = store.getCredential('Global', 'telegram');
  if (!cred?.token || !cred?.chatId || !send) return { skipped: 'notConfigured' };
  const today = todayParis(now);
  const { alerts } = alertsForDay(state, today, 'live');
  const results = [];
  for (const a of alerts) {
    const t = +now;
    if (!store.claimNotification(a.key, t)) { results.push({ key: a.key, skipped: true }); continue; }
    try { await send(cred, a.text); store.finishNotification(a.key, true, t); results.push({ key: a.key, sent: true }); }
    catch (e) { store.finishNotification(a.key, false, t, e.message); results.push({ key: a.key, error: e.message }); }
  }
  return { date: today, results };
}
