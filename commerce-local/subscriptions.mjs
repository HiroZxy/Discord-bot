// Abonnements : conversion, prorata, échéances, messages d'alerte. Fonctions pures.
const cents = n => Math.round((n + Number.EPSILON) * 100) / 100;
const noon = d => new Date(d + 'T12:00:00Z');
const iso = x => x.toISOString().slice(0, 10);
const addDays = (d, n) => { const x = noon(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
const dim = (y, m) => new Date(Date.UTC(y, m, 0, 12)).getUTCDate(); // m: 1..12
const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dist = (a, b) => Math.round((noon(b) - noon(a)) / 86400000);
const pad = n => String(n).padStart(2, '0');
const clampDate = (y, m, d) => `${y}-${pad(m)}-${pad(Math.min(d, dim(y, m)))}`;
const fmtMoney = v => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const fmtDate = d => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(noon(d));

export function subscriptionEur(sub, usdEurRate = 0.92) {
  return sub.currency === 'USD' ? cents(sub.amount * usdEurRate) : sub.amount;
}
export const isLiveSub = (sub, date) => !sub.deleted && (!sub.start || date >= sub.start) && (!sub.cancelled || date < sub.cancelled);
export function subscriptionDayCost(sub, date, usdEurRate) {
  if (!isLiveSub(sub, date)) return 0;
  const eur = subscriptionEur(sub, usdEurRate);
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  return sub.frequency === 'annual' ? eur / (leap(y) ? 366 : 365) : eur / dim(y, m);
}
export function monthlyEquivalent(sub, usdEurRate) {
  const eur = subscriptionEur(sub, usdEurRate);
  return sub.frequency === 'annual' ? eur / 12 : eur;
}
export function nextDue(sub, today) {
  if (sub.deleted) return null;
  if (sub.cancelled && sub.cancelled <= today) return null;
  const ref = sub.next || sub.start || today;
  const lower = [today, ref, sub.start].filter(Boolean).sort().at(-1);
  const day = Number(sub.billingDay) || Number(ref.slice(8, 10));
  let y = Number(lower.slice(0, 4)), m = Number(lower.slice(5, 7)), due;
  if (sub.frequency === 'annual') {
    const am = Number(sub.annualMonth) || Number(ref.slice(5, 7));
    due = clampDate(y, am, day);
    if (due < lower) due = clampDate(y + 1, am, day);
  } else {
    due = clampDate(y, m, day);
    if (due < lower) { m++; if (m > 12) { m = 1; y++; } due = clampDate(y, m, day); }
  }
  if (sub.cancelled && due >= sub.cancelled) return null;
  return due;
}
export function activeSubs(subs, mode, today) {
  return (subs || []).filter(s => !s.deleted && (s.dataset || 'live') === mode && !(s.cancelled && s.cancelled <= today));
}
export function monthlyTotal(subs, mode, today, rate) {
  return cents(activeSubs(subs, mode, today).reduce((t, s) => t + monthlyEquivalent(s, rate), 0));
}
export function alertsForDay(state, today, mode = 'live') {
  const rate = state.settings?.usdEurRate ?? 0.92;
  const items = [];
  for (const sub of activeSubs(state.subs, mode, today)) {
    const due = nextDue(sub, today);
    if (!due) continue;
    const d = dist(today, due);
    if (d >= 0 && d <= 3) items.push({ id: sub.id, name: sub.name, due, days: d, amount: subscriptionEur(sub, rate), notes: sub.notes || '', shop: sub.shop });
  }
  items.sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : a.name.localeCompare(b.name, 'fr'));
  const totalUpcoming = cents(items.filter(i => i.days > 0).reduce((s, i) => s + i.amount, 0));
  const totalToday = cents(items.filter(i => i.days === 0).reduce((s, i) => s + i.amount, 0));
  const balance = state.settings?.availableBalance;
  const updatedAt = state.settings?.balanceUpdatedAt;
  const missing = Number.isFinite(balance) ? cents(Math.max(0, totalUpcoming - balance)) : null;
  const stale = Number.isFinite(balance) && (!updatedAt || Date.parse(today + 'T12:00:00Z') - Date.parse(updatedAt) > 72 * 3600 * 1000);
  const balanceMessage = !Number.isFinite(balance) ? 'Solde à renseigner.' : missing > 0 ? `⚠️ Solde insuffisant : il manque ${fmtMoney(missing)} €` : `Solde disponible : ${fmtMoney(balance)} €.`;
  const messages = items.map(i => {
    const lines = i.days === 0
      ? [`Prélevé aujourd'hui : ${i.name} – ${fmtMoney(i.amount)} €`, `Total à prélever sur les 3 prochains jours : ${fmtMoney(totalUpcoming)} €.`, balanceMessage]
      : [`Dans ${i.days} jour${i.days > 1 ? 's' : ''} : ${i.name} – ${fmtMoney(i.amount)} € le ${fmtDate(i.due)}.`, `Total à prélever sur les 3 prochains jours : ${fmtMoney(totalUpcoming)} €.`, balanceMessage, ...(stale ? ['Pense à mettre à jour ton solde.'] : []), ...(i.notes ? [i.notes] : [])];
    return { ...i, key: `${today}:${i.id}:${i.due}:${i.days}`, text: lines.join('\n') };
  });
  return { date: today, alerts: messages, totalUpcoming, totalToday, balance: Number.isFinite(balance) ? balance : null, missing, balanceStale: stale, balanceMessage, balanceUpdatedAt: updatedAt || null };
}
export function weekPreview(state, today, mode = 'live') {
  const out = []; const wd = noon(today).getUTCDay(); const toSunday = (7 - wd) % 7;
  for (let i = 0; i <= toSunday; i++) { const d = addDays(today, i); const a = alertsForDay(state, d, mode); if (a.alerts.length) out.push({ date: d, messages: a.alerts.map(x => x.text) }); }
  return out;
}
