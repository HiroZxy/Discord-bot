// Serveur MCP stdio (JSON-RPC 2.0, une ligne par message). stdout = JSON-RPC uniquement ; diagnostics sur stderr.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { makeReader, TOOLS, validateArgs, ToolError } from './commerce-reader.mjs';

export function createMcpHandler(reader = makeReader()) {
  return async function handle(msg) {
    const { id, method, params } = msg || {};
    const isNotification = id === undefined || id === null;
    const reply = result => (isNotification ? null : { jsonrpc: '2.0', id, result });
    const fail = (code, message) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message } });
    if (msg?.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Requête invalide');
    switch (method) {
      case 'initialize': return reply({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'commerce', version: '1.0.0' }, instructions: 'Outils en lecture seule sur l’app locale Commerce. Les montants sont en EUR ; le bénéfice est une estimation.' });
      case 'notifications/initialized': case 'notifications/cancelled': return null;
      case 'ping': return reply({});
      case 'tools/list': return reply({ tools: TOOLS });
      case 'tools/call': {
        const name = params?.name;
        try {
          const args = validateArgs(name, params?.arguments);
          const out = await reader[name](args);
          return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError: false });
        } catch (e) {
          if (!(e instanceof ToolError)) console.error('commerce-mcp:', String(e.message).slice(0, 200));
          return reply({ content: [{ type: 'text', text: e instanceof ToolError ? e.message : 'Erreur interne du connecteur.' }], isError: true });
        }
      }
      default: return fail(-32601, 'Méthode non prise en charge (connecteur en lecture seule)');
    }
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const handle = createMcpHandler();
  const rl = createInterface({ input: process.stdin });
  rl.on('line', async line => {
    if (!line.trim()) return;
    let msg; try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }) + '\n'); return; }
    const out = await handle(msg); if (out) process.stdout.write(JSON.stringify(out) + '\n');
  });
  console.error('commerce-mcp prêt (lecture seule).');
}
