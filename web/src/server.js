import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = openDatabase(process.env.DB_PATH || join(root, 'data/weaver.db'));
function staticFile(res, name) {
  const dist = resolve(root, '../client/app/dist');
  const file = resolve(dist, name);
  if (!file.startsWith(dist + sep)) { res.writeHead(404); return res.end(); }
  const type = name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.woff2') ? 'font/woff2' : name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.webp') ? 'image/webp' : name.endsWith('.png') ? 'image/png' : name.endsWith('.txt') ? 'text/plain' : name.endsWith('.webmanifest') ? 'application/manifest+json' : name.endsWith('.xml') ? 'application/xml' : 'text/html';
  let data;
  try { data = readFileSync(file); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}
const app = createApp({ db, env: process.env, staticFile });
const server = createServer((req, res) => app.handle(req, res));
server.listen(Number(process.env.PORT || 3333), process.env.HOST || '127.0.0.1',
  () => console.log(`better-pr web listening at ${process.env.BASE_URL || 'http://localhost:3333'}`));
const timer = setInterval(() => app.due().catch(console.error), 15_000);
timer.unref();
app.due().catch(console.error);
