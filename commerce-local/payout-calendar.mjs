// Calendrier estimatif des réceptions bancaires des versements Shopify, selon la règle choisie dans Trésorerie.
const noon = d => new Date(d + 'T12:00:00Z');
const addDays = (d, n) => { const x = noon(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const RULES = { manual: 'Manuel (je saisis la date)', same_day: 'Même jour que la date Shopify', offset: 'Décalage fixe en jours ouvrés', two_slots: 'Deux créneaux : 1er le jour même, 2e le jour ouvré suivant' };
export function isBusinessDay(d, closed = []) { const w = noon(d).getUTCDay(); return w !== 0 && w !== 6 && !closed.includes(d); }
export function nextBusinessDay(d, closed = [], includeSelf = false) { let x = includeSelf ? d : addDays(d, 1); while (!isBusinessDay(x, closed)) x = addDays(x, 1); return x; }
export function addBusinessDays(d, n, closed = []) { let x = d; for (let i = 0; i < n; i++) x = nextBusinessDay(x, closed); return n === 0 ? nextBusinessDay(d, closed, true) : x; }

export function buildPayoutCalendar(payouts, settings = {}, today, movements = []) {
  const closed = settings.payoutClosedDates || [], rule = settings.payoutReceiptRule || 'manual';
  const manual = settings.payoutReceiptDates || {}, pointage = settings.balanceUpdatedAt ? settings.balanceUpdatedAt.slice(0, 10) : null;
  const sorted = [...payouts].sort((a, b) => (a.issuedAt || a.date).localeCompare(b.issuedAt || b.date) || a.id.localeCompare(b.id));
  const perDay = new Map(), totalPerDay = new Map();
  for (const p of sorted) totalPerDay.set(p.date, (totalPerDay.get(p.date) || 0) + 1);
  return sorted.map(p => {
    const sourceId = `payout:${p.shopId}:${p.id}`;
    const seq = (perDay.get(p.date) || 0) + 1; perDay.set(p.date, seq);
    const tie = sorted.filter(q => q !== p && q.date === p.date && q.issuedAt && q.issuedAt === p.issuedAt).length > 0;
    let expected = null, reason = '';
    if (manual[sourceId]) { expected = manual[sourceId]; reason = 'Date corrigée manuellement.'; }
    else if (rule === 'same_day') { expected = nextBusinessDay(p.date, closed, true); reason = expected === p.date ? 'Même jour que la date Shopify.' : 'Jour non ouvré : report au prochain jour ouvré.'; }
    else if (rule === 'offset') { const n = Number(settings.payoutReceiptOffset) || 0; expected = addBusinessDays(p.date, n, closed); reason = `Date Shopify + ${n} jour(s) ouvré(s).`; }
    else if (rule === 'two_slots') {
      if (!isBusinessDay(p.date, closed)) { expected = nextBusinessDay(p.date, closed); reason = 'Versement émis un jour non ouvré : prochain jour ouvré.'; }
      else if (seq === 1) { expected = p.date; reason = 'Premier créneau du jour : réception le jour même.'; }
      else { expected = nextBusinessDay(p.date, closed); reason = 'Deuxième créneau : jour ouvré suivant.'; }
      if (tie) reason += ' Horodatages identiques : ordre incertain, à corriger si besoin.';
    } else reason = 'Règle manuelle : saisis la date de réception.';
    const conf = movements.find(m => m.sourceId === sourceId && m.status === 'confirmed');
    const review = movements.find(m => m.sourceId === sourceId && m.status === 'not_received');
    const failed = ['FAILED', 'CANCELED', 'CANCELLED'].includes(p.status);
    if (!conf && !failed && expected && expected < today && ['SCHEDULED', 'IN_TRANSIT'].includes(p.status) && rule !== 'manual' && !manual[sourceId]) { expected = nextBusinessDay(today, closed, true); reason += ' Toujours programmé : décalé au prochain jour ouvré.'; }
    const historical = !!pointage && p.date < pointage && !conf;
    let bankStatus = 'expected';
    if (conf) bankStatus = 'received'; else if (failed) bankStatus = 'failed'; else if (review) bankStatus = 'not_received';
    else if (historical || (expected && expected < today)) bankStatus = 'to_check';
    return { ...p, sourceId, sourceDate: p.date, expectedDate: expected, receivedDate: conf?.date || null, sequence: seq, slots: totalPerDay.get(p.date), providerStatus: p.status, bankStatus, reason, historical, receivedAmount: conf?.amount ?? null, included: conf?.included ?? false };
  });
}
