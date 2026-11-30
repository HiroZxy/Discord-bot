// Ajoute uniquement l'entrée « commerce » à la configuration de Claude Desktop, après sauvegarde. Usage : node install-claude.mjs [--dry-run] [--port 3000]
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir, platform } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2); const dry = args.includes('--dry-run');
const port = Number(args[args.indexOf('--port') + 1]) || 3000;
export function claudeConfigPath(os = platform(), home = homedir(), env = process.env) {
  if (os === 'darwin') return join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (os === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude', 'claude_desktop_config.json');
}
export function mergeConfig(existing, entry) {
  const cfg = existing && typeof existing === 'object' ? structuredClone(existing) : {};
  cfg.mcpServers = { ...(cfg.mcpServers || {}), commerce: entry };
  return cfg;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = claudeConfigPath();
  const entry = { command: process.execPath, args: [join(HERE, 'mcp-commerce.mjs')], env: { COMMERCE_URL: `http://127.0.0.1:${port}` } };
  let existing = {};
  if (existsSync(file)) { try { existing = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error('Configuration Claude illisible : rien n’a été modifié. Corrige le JSON puis relance.'); process.exit(1); } }
  const next = mergeConfig(existing, entry);
  if (dry) { console.log(`Fichier : ${file}\nEntrée ajoutée :\n${JSON.stringify({ commerce: entry }, null, 2)}`); process.exit(0); }
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) { const bak = file + '.backup-' + new Date().toISOString().replace(/[:.]/g, '-'); copyFileSync(file, bak); console.log('Sauvegarde : ' + bak); }
  writeFileSync(file, JSON.stringify(next, null, 2));
  console.log(`Connecteur Commerce ajouté (${Object.keys(next.mcpServers).length} serveur(s) MCP au total, les autres sont conservés).\nRedémarre Claude Desktop. Le serveur Commerce doit être lancé (http://127.0.0.1:${port}).`);
}
