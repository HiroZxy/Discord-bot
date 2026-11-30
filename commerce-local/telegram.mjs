// Transport Telegram (API officielle). Le token n'apparaît que dans le chemin de l'appel serveur, jamais dans un log.
import { httpJson, ConnectorError } from './connectors.mjs';
export const validToken = t => /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(String(t || ''));
export const validChatId = c => /^-?\d{1,20}$/.test(String(c ?? ''));
async function call(token, method, payload, opts = {}) {
  if (!validToken(token)) throw new ConnectorError('Token de bot Telegram invalide (format numéro:secret).');
  let r;
  try { r = await httpJson(`https://api.telegram.org/bot${token}/${method}`, { ...opts, timeout: 15000, method: 'POST', label: 'Telegram', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); }
  catch (e) { throw new ConnectorError(e.message.replaceAll(token, '[token]')); }
  if (r.status === 401 || r.status === 404) throw new ConnectorError('Telegram refuse ce token de bot.');
  if (r.status === 403) throw new ConnectorError('Le bot n’a pas accès à cette conversation : envoie /start au bot.');
  if (!r.json?.ok) throw new ConnectorError('Telegram a refusé la requête' + (r.json?.description ? ' : ' + String(r.json.description).replaceAll(token, '[token]').slice(0, 120) : '.'));
  return r.json.result;
}
export async function getMe(token, opts) { return call(token, 'getMe', {}, opts); }
export async function findPrivateChats(token, opts) {
  const updates = await call(token, 'getUpdates', { limit: 100, timeout: 0, allowed_updates: ['message'] }, opts);
  const map = new Map();
  for (const u of updates) { const c = u.message?.chat; if (c?.type === 'private') map.set(String(c.id), { id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || 'Conversation privée' }); }
  return [...map.values()];
}
export async function getChat(token, chatId, opts) { if (!validChatId(chatId)) throw new ConnectorError('Chat ID invalide (numérique).'); return call(token, 'getChat', { chat_id: chatId }, opts); }
export async function sendText(token, chatId, text, opts) {
  if (!validChatId(chatId)) throw new ConnectorError('Chat ID invalide.');
  return call(token, 'sendMessage', { chat_id: chatId, text: String(text).slice(0, 4000), link_preview_options: { is_disabled: true } }, opts);
}
