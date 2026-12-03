#!/usr/bin/env node
// F11-7 browser check on the owner's PC: serves the built screens (frontend/dist) and passes every /api request to the real
// backend, so the screens talk to the real database. Nothing else is changed: the vite settings (a protected file) keep their
// proxy for the mock API only. Listens on 127.0.0.1 only.
//   CRM_BACKEND_URL     the backend (default http://127.0.0.1:3000)
//   CRM_SCREEN_PORT     this server's port (default 5180)
//
// The backend needs its own settings (backend/src/config/env.ts): the database from CRM_DB_* (not CRM_META_DB_*), and this
// server's address in CORS_ORIGINS, e.g. http://127.0.0.1:5180 (the browser's Origin is passed on; without it a write is
// refused as "CORS origin is not allowed").
// Windows PowerShell:  pnpm build; node backend/dist/src/main.js  (another window); node scripts/meta-db/serve-screens.mjs
// Then open http://127.0.0.1:5180/admin/customization?hq=off, sign in with the account of seed-screen-check-user.mjs, and
// go to /engine/lead, /engine-admin/codes or /engine-admin/versions.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const root = path.join(repo, 'frontend/dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

/** The file under frontend/dist for a path; the page itself for a screen address (the screens route in the browser). */
export function fileFor(urlPath, base = root) {
  let rel;
  try { rel = decodeURIComponent(urlPath.split('?')[0]); } catch { return undefined; }
  const file = path.resolve(base, `.${rel}`);
  if (file !== base && !file.startsWith(base + path.sep)) return undefined;
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  return path.extname(rel) ? undefined : path.join(base, 'index.html');
}

function pass(req, res, backend) {
  const target = new URL(req.url, backend);
  const out = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, answer => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  out.on('error', e => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end(`backend not reachable: ${e.code ?? e.message}`); });
  req.pipe(out);
}

function main() {
  const backend = (process.env.CRM_BACKEND_URL ?? '').trim() || 'http://127.0.0.1:3000';
  const port = Number(process.env.CRM_SCREEN_PORT || 5180);
  if (!fs.existsSync(path.join(root, 'index.html'))) { console.error('frontend/dist/index.html is missing: run pnpm build first'); process.exitCode = 1; return; }
  http.createServer((req, res) => {
    if (req.url === '/api' || req.url.startsWith('/api/')) return pass(req, res, backend);
    const file = fileFor(req.url);
    if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1', () => console.log(`[screens] http://127.0.0.1:${port}  (api -> ${backend})`));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
