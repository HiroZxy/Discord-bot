// Worker autonome (LaunchAgent, toutes les 60 s) : ouvre la base, vérifie, ferme.
import { openStore } from './storage.mjs';
import { runNotificationCheck } from './notifications.mjs';
import { sendText } from './telegram.mjs';
const store = openStore();
try {
  const r = await runNotificationCheck(store, { send: (cred, text) => sendText(cred.token, cred.chatId, text) });
  if (r.results?.some(x => x.sent || x.error)) console.log(new Date().toISOString(), JSON.stringify(r.results.map(x => ({ sent: !!x.sent, error: x.error || null }))));
} catch (e) { console.error(new Date().toISOString(), 'Erreur rappel :', e.message); process.exitCode = 1; }
finally { store.close(); }
