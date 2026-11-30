// Service macOS des rappels d'abonnements (worker Telegram, toutes les 60 s).
// Sans option : prépare le plist dans work/. Avec --install : l'écrit dans ~/Library/LaunchAgents et l'active.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir, platform } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchAgentPlist } from './install-startup.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const LABEL = 'fr.commerce.subscription-reminders';
const plist = launchAgentPlist({ label: LABEL, node: process.execPath, script: join(HERE, 'notifications-worker.mjs'), dir: HERE, port: 3000, interval: 60, keepAlive: false, logName: 'notifications-worker' });
mkdirSync(join(HERE, 'work'), { recursive: true }); mkdirSync(join(HERE, 'data'), { recursive: true, mode: 0o700 });
writeFileSync(join(HERE, 'work', LABEL + '.plist'), plist);
if (!process.argv.includes('--install')) { console.log(`Plist préparé : work/${LABEL}.plist (non installé). Lance avec --install pour l'activer.`); process.exit(0); }
if (platform() !== 'darwin') { console.error('--install concerne macOS. Sur un autre système, planifie notifications-worker.mjs chaque minute (Planificateur de tâches / systemd timer).'); process.exit(1); }
const dest = join(homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
writeFileSync(dest, plist);
const uid = execFileSync('id', ['-u']).toString().trim();
try { execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`], { stdio: 'ignore' }); } catch {}
execFileSync('launchctl', ['bootstrap', `gui/${uid}`, dest]);
const out = execFileSync('launchctl', ['print', `gui/${uid}/${LABEL}`]).toString();
console.log(/state = /.test(out) ? '✓ Service de rappels chargé (exécution toutes les 60 s, envois après 9 h Paris).' : 'Service écrit mais état inconnu : vérifie « launchctl print gui/' + uid + '/' + LABEL + ' ».');
console.log('Logs : data/notifications-worker.log et data/notifications-worker-error.log');
