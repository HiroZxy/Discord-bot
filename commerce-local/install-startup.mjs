// Installation stable + démarrage automatique + contrôle de santé.
// Usage : node install-startup.mjs install | status | verify | uninstall   [--port 3000] [--no-desktop]
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readdirSync, statSync, chmodSync, unlinkSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir, platform } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OS = platform();
const args = process.argv.slice(2); const cmd = args[0] || 'install';
const PORT = Number(args[args.indexOf('--port') + 1]) || 3000;
const LABEL = 'fr.commerce.app';
export const APP_FILES = ['package.json', 'README.md', 'TUTO_INSTALLATION_RAPIDE.md', 'TUTO_CLAUDE.md', 'TUTO_TRESORERIE.md', 'server.mjs', 'storage.mjs', 'connectors.mjs', 'catalogue-pricing.mjs', 'meta-accounts.mjs', 'meta-reports.mjs', 'install-startup.mjs', 'roas.mjs', 'cashflow.mjs', 'payout-calendar.mjs', 'commerce-reader.mjs', 'mcp-commerce.mjs', 'install-claude.mjs', 'calculations.mjs', 'payments.mjs', 'analytics.mjs', 'subscriptions.mjs', 'telegram.mjs', 'notifications.mjs', 'notifications-worker.mjs', 'install-notifications.mjs'];
export const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
export const installDir = (os = OS, home = homedir(), env = process.env) => os === 'darwin' ? join(home, 'Library', 'Application Support', 'Commerce') : os === 'win32' ? join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Commerce') : join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'commerce');
export function launchAgentPlist({ label, node, script, dir, port, interval = null, keepAlive = true, logName = 'server' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${xml(label)}</string>
<key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(script)}</string></array>
<key>WorkingDirectory</key><string>${xml(dir)}</string>
<key>EnvironmentVariables</key><dict><key>PORT</key><string>${xml(port)}</string></dict>
<key>RunAtLoad</key><true/>
${keepAlive ? '<key>KeepAlive</key><true/>\n<key>ThrottleInterval</key><integer>10</integer>' : ''}${interval ? `<key>StartInterval</key><integer>${interval}</integer>` : ''}
<key>StandardOutPath</key><string>${xml(join(dir, 'data', logName + '.log'))}</string>
<key>StandardErrorPath</key><string>${xml(join(dir, 'data', logName + '-error.log'))}</string>
</dict></plist>
`;
}
export function openCommand({ dir, port, node, label }) {
  const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
  return `#!/bin/bash
# Ouvre Commerce : vérifie la santé, sollicite le service si besoin, n'arrête jamais un processus inconnu.
PORT=${port}; URL="http://localhost:$PORT/"; LABEL=${q(label)}; DIR=${q(dir)}; NODE=${q(node)}
health() { /usr/bin/curl -fsS -m 3 "http://127.0.0.1:$PORT/api/data" >/dev/null 2>&1; }
if health; then open "$URL"; exit 0; fi
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then
  echo "Démarrage du service Commerce…"; launchctl kickstart "gui/$(id -u)/$LABEL" >/dev/null 2>&1
else
  echo "Service non installé : lancement de secours. Garde cette fenêtre Terminal ouverte."
  cd "$DIR" && "$NODE" server.mjs &
fi
for i in $(seq 1 30); do if health; then open "$URL"; exit 0; fi; sleep 1; done
echo "Commerce ne répond pas sur le port $PORT."
echo "Regarde le journal : $DIR/data/server-error.log (aucun secret n'y est écrit)."
echo "Si un autre programme utilise le port $PORT, ferme-le toi-même : Commerce ne l'arrête pas."
read -n 1 -s -r -p "Appuie sur une touche pour fermer."
`;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function healthy(port, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const a = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) }); const b = await fetch(`http://127.0.0.1:${port}/api/data`, { signal: AbortSignal.timeout(5000) }); if (a.ok && b.ok && (await b.json()).cash) return true; } catch {}
    await sleep(700);
  }
  return false;
}
async function portUsedByOther(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/data`, { signal: AbortSignal.timeout(2000) }); const j = await r.json().catch(() => null); return j && j.cash ? 'commerce' : 'other'; }
  catch (e) { return e.cause?.code === 'ECONNREFUSED' || e.name === 'TimeoutError' ? null : 'other'; }
}
function copyApp(target) {
  if (resolve(target) === resolve(HERE)) return 'Déjà dans le dossier stable.';
  mkdirSync(join(target, 'public', 'assets'), { recursive: true });
  let note = '';
  if (existsSync(join(target, 'server.mjs'))) {
    const bak = join(target, 'backup-app-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'));
    mkdirSync(join(bak, 'public', 'assets'), { recursive: true });
    for (const f of APP_FILES) if (existsSync(join(target, f))) copyFileSync(join(target, f), join(bak, f));
    for (const f of readdirSync(join(target, 'public'))) if (statSync(join(target, 'public', f)).isFile()) copyFileSync(join(target, 'public', f), join(bak, 'public', f));
    note = `Ancienne version sauvegardée dans ${bak} (données conservées). `;
  }
  for (const f of APP_FILES) if (existsSync(join(HERE, f))) copyFileSync(join(HERE, f), join(target, f));
  for (const sub of ['public', 'public/assets']) for (const f of readdirSync(join(HERE, sub))) { const p = join(HERE, sub, f); if (statSync(p).isFile()) copyFileSync(p, join(target, sub, f)); }
  mkdirSync(join(target, 'data'), { recursive: true, mode: 0o700 }); mkdirSync(join(target, 'work'), { recursive: true });
  return note + `Application copiée dans ${target} (le dossier data/ existant n’est jamais écrasé).`;
}
const uid = () => execFileSync('id', ['-u']).toString().trim();
const lc = (...a) => { try { return { ok: true, out: execFileSync('launchctl', a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString() }; } catch (e) { return { ok: false, out: (e.stderr || '').toString() }; } };
const pidOf = () => { const r = lc('print', `gui/${uid()}/${LABEL}`); const m = r.ok && r.out.match(/\bpid = (\d+)/); return m ? Number(m[1]) : null; };

async function macInstall() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 24) { console.error(`Node ${process.versions.node} détecté : installe Node 24 (nodejs.org, version LTS) puis relance.`); process.exit(1); }
  try { await import('node:sqlite'); } catch { console.error('node:sqlite indisponible dans ce Node : installe Node 24 officiel.'); process.exit(1); }
  const dir = installDir(); console.log(copyApp(dir));
  const used = await portUsedByOther(PORT);
  if (used === 'other') { console.error(`Le port ${PORT} est occupé par un autre programme : rien n’a été arrêté. Libère-le ou relance avec --port 3010.`); process.exit(2); }
  const agents = join(homedir(), 'Library', 'LaunchAgents'); mkdirSync(agents, { recursive: true });
  const plist = join(agents, LABEL + '.plist');
  writeFileSync(plist, launchAgentPlist({ label: LABEL, node: process.execPath, script: join(dir, 'server.mjs'), dir, port: PORT }));
  lc('bootout', `gui/${uid()}/${LABEL}`); await sleep(1000);
  if (used === 'commerce') { console.log('Un serveur Commerce lancé à la main répond déjà sur ce port : ferme sa fenêtre Terminal, puis relance l’installation.'); process.exit(2); }
  const b = lc('bootstrap', `gui/${uid()}`, plist);
  if (!b.ok) { console.error('launchctl bootstrap a échoué : ' + b.out.trim()); process.exit(1); }
  console.log('Service enregistré. Vérification réelle…');
  if (!await healthy(PORT)) { console.error(`Service enregistré mais le serveur ne répond pas : voir ${join(dir, 'data', 'server-error.log')}. Démarrage automatique NON validé.`); process.exit(1); }
  console.log(`✓ Commerce répond sur http://localhost:${PORT}/ (page et /api/data).`);
  await keepAliveTest();
  if (!args.includes('--no-desktop')) {
    const cmdFile = join(homedir(), 'Desktop', 'Ouvrir Commerce.command');
    const content = openCommand({ dir, port: PORT, node: process.execPath, label: LABEL });
    writeFileSync(join(dir, 'Ouvrir Commerce.command'), content); chmodSync(join(dir, 'Ouvrir Commerce.command'), 0o755);
    if (!existsSync(cmdFile)) { writeFileSync(cmdFile, content); chmodSync(cmdFile, 0o755); console.log('✓ Raccourci créé sur le Bureau : « Ouvrir Commerce ».'); }
    else console.log('Un raccourci « Ouvrir Commerce » existe déjà sur le Bureau : conservé tel quel.');
  }
  console.log('Note : le redémarrage après une vraie ouverture de session n’est pas testé par ce script (RunAtLoad est activé). Déconnecte-toi / reconnecte-toi une fois pour le confirmer.');
}
async function keepAliveTest() {
  const pid = pidOf(); if (!pid) { console.log('PID du service introuvable : test de relance non effectué.'); return false; }
  try { process.kill(pid, 'SIGTERM'); } catch { console.log('Impossible d’arrêter le processus du service pour le test.'); return false; }
  await sleep(12000);
  const pid2 = pidOf(); const ok = pid2 && pid2 !== pid && await healthy(PORT, 20000);
  console.log(ok ? `✓ Relance automatique vérifiée (processus ${pid} arrêté → ${pid2} relancé, routes OK).` : '✗ Le service ne s’est pas relancé correctement : démarrage automatique NON validé.');
  return ok;
}
async function main() {
  if (OS === 'darwin') {
    if (cmd === 'install') return macInstall();
    if (cmd === 'status') { const p = pidOf(); console.log(p ? `Service actif (pid ${p}).` : 'Service non chargé.'); console.log(await healthy(PORT, 4000) ? `Routes OK sur http://localhost:${PORT}/` : 'Le serveur ne répond pas.'); return; }
    if (cmd === 'verify') { console.log(await healthy(PORT, 5000) ? 'Routes OK.' : 'Le serveur ne répond pas.'); await keepAliveTest(); return; }
    if (cmd === 'uninstall') { lc('bootout', `gui/${uid()}/${LABEL}`); const plist = join(homedir(), 'Library', 'LaunchAgents', LABEL + '.plist'); if (existsSync(plist)) unlinkSync(plist); console.log(`Service retiré. Données conservées dans ${join(installDir(), 'data')}.`); return; }
  }
  if (OS === 'win32') {
    const dir = installDir(); if (cmd === 'install') console.log(copyApp(dir));
    const launcher = join(dir, 'Commerce.cmd');
    writeFileSync(launcher, `@echo off\r\ncd /d "${dir}"\r\nset PORT=${PORT}\r\n"${process.execPath}" server.mjs >> "${join(dir, 'data', 'server.log')}" 2>> "${join(dir, 'data', 'server-error.log')}"\r\n`);
    writeFileSync(join(dir, 'Ouvrir Commerce.cmd'), `@echo off\r\npowershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:${PORT}/api/data -TimeoutSec 3 | Out-Null } catch { schtasks /Run /TN Commerce | Out-Null; Start-Sleep 8 }"\r\nstart "" http://localhost:${PORT}/\r\n`);
    if (cmd === 'install') { try { execFileSync('schtasks', ['/Create', '/F', '/SC', 'ONLOGON', '/TN', 'Commerce', '/TR', `"${launcher}"`, '/RL', 'LIMITED']); execFileSync('schtasks', ['/Run', '/TN', 'Commerce']); console.log(await healthy(PORT) ? '✓ Tâche Commerce créée et serveur joignable.' : 'Tâche créée mais serveur injoignable : voir data\\server-error.log.'); } catch (e) { console.error('Création de la tâche impossible : ' + e.message); } }
    if (cmd === 'uninstall') { try { execFileSync('schtasks', ['/Delete', '/F', '/TN', 'Commerce']); } catch {} console.log('Tâche retirée, données conservées.'); }
    return;
  }
  // Linux : service utilisateur systemd.
  const dir = installDir(); if (cmd === 'install') console.log(copyApp(dir));
  const unitDir = join(homedir(), '.config', 'systemd', 'user'); mkdirSync(unitDir, { recursive: true });
  const unit = join(unitDir, 'commerce.service');
  if (cmd === 'install') {
    writeFileSync(unit, `[Unit]\nDescription=Commerce (local)\n\n[Service]\nWorkingDirectory=${dir}\nEnvironment=PORT=${PORT}\nExecStart="${process.execPath}" "${join(dir, 'server.mjs')}"\nRestart=on-failure\nRestartSec=10\n\n[Install]\nWantedBy=default.target\n`);
    try { execFileSync('systemctl', ['--user', 'daemon-reload']); execFileSync('systemctl', ['--user', 'enable', '--now', 'commerce.service']); console.log(await healthy(PORT) ? '✓ Service utilisateur actif et joignable.' : 'Service créé mais injoignable : journalctl --user -u commerce'); } catch (e) { console.error('systemctl indisponible : lance « npm run dev » dans ' + dir); }
  }
  if (cmd === 'uninstall') { try { execFileSync('systemctl', ['--user', 'disable', '--now', 'commerce.service']); } catch {} if (existsSync(unit)) unlinkSync(unit); console.log('Service retiré, données conservées.'); }
  if (cmd === 'status') console.log(await healthy(PORT, 4000) ? 'Routes OK.' : 'Le serveur ne répond pas.');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
