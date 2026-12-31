// Starts the real Workers runtime with a fresh, throwaway database.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// TITW_CONFIG=.packed/wrangler.json tests the packed build from scripts/pack.mjs.
const config = process.env.TITW_CONFIG ? ['-c', process.env.TITW_CONFIG] : [];
export async function startServer(port, vars = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'titw-'));
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir, ...config], { env, stdio: 'pipe' });
  const p = spawn('npx', ['wrangler', 'dev', ...config, '--port', String(port), '--persist-to', dir, '--var', 'SETUP_CODE:test-setup-code-123', ...vars, '--show-interactive-dev-session=false', '--inspector-port', String(port + 1000)], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
  const stop = () => { try { process.kill(-p.pid); } catch {} fs.rmSync(dir, { recursive: true, force: true }); };
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/api/state')).status === 401) return { base, stop, log: () => log }; } catch {} await new Promise(r => setTimeout(r, 250)); }
  stop(); throw new Error('Server did not start\n' + log);
}
