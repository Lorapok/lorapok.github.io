import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
let active = false;
function finish(res, status) { res.writeHead(status, { 'cache-control': 'no-store' }); res.end(); }
createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return finish(res, 204);
  if (req.method !== 'POST' || req.url !== '/draft') return finish(res, 404);
  if (active) return finish(res, 409);
  if (!process.env.FIREBASE_SERVICE_ACCOUNT || !process.env.GEMINI_API_KEY) return finish(res, 503);
  active = true;
  const child = spawn(process.execPath, ['/app/agent/index.js', '--once'], {
    cwd: '/app/agent',
    env: {
      PATH: process.env.PATH, NODE_ENV: 'production',
      FIREBASE_SERVICE_ACCOUNT: process.env.FIREBASE_SERVICE_ACCOUNT,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      LOLABO_PRIVATE_DRAFT: 'true'
    },
    stdio: ['ignore', 'ignore', 'ignore']
  });
  const limit = setTimeout(() => child.kill('SIGKILL'), 11 * 60_000);
  child.on('error', () => {});
  child.once('close', (code) => {
    clearTimeout(limit);
    active = false;
    finish(res, code === 0 ? 204 : 502);
  });
}).listen(8080, '0.0.0.0');
