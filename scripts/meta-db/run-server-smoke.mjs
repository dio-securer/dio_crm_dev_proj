#!/usr/bin/env node
// F13a: the built API server against a real PostgreSQL database, over HTTP. It starts backend/dist/src/main.js on a
// free port, waits until it reports the database as up, signs in as its own account of company -1 (server.smoke.f13a,
// role SALES_REP, made here with a random password that is never printed, turned off again at the end; the owner's
// screen-check account is not touched) and calls every GET route that takes no path value. The check fails when the server logs a database error. One kind is listed, not failed: a statement on a
// table of the configuration layer that no script in database/ creates (crm_config_*, crm_extension_*, crm_hq_*,
// crm_standard_*) - those tables had no definition before F13a either.
// Needs: pnpm build, the schema (apply-schema.mjs) and company -1 (seed-virtual-erp-org.mjs). Settings as settings.mjs.
//
// Windows PowerShell:  pnpm build; node scripts/meta-db/run-server-smoke.mjs
// Result: .guard/real-db/server-smoke-<time>.json
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { errorLine, openPool, transactional, writeResult } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOGIN = 'server.smoke.f13a';
const OFF_SQL = ['UPDATE crm_user SET is_active = false, updated_at = now() WHERE company_id = -1 AND login_id = @login',
  'UPDATE crm_refresh_token SET revoked_at = now() WHERE revoked_at IS NULL AND user_id IN (SELECT user_id FROM crm_user WHERE company_id = -1 AND login_id = @login)',
  'DELETE FROM crm_user_role WHERE user_id IN (SELECT user_id FROM crm_user WHERE company_id = -1 AND login_id = @login)'];
const NO_DEFINITION = /relation "crm_(config|extension|hq|standard)_\w+" does not exist/;
const DB_ERROR = /ExceptionsHandler\]\s*(?:\x1b\[[0-9;]*m)*\s*error: (.*)/;
const plain = text => text.replace(/\x1b\[[0-9;]*m/g, '');
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const started = new Date().toISOString();
  const steps = [], secrets = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, '', secrets) }); throw e; }
  };
  const password = crypto.randomBytes(18).toString('base64url');
  secrets.push(password);
  const seed = args => spawnSync(process.execPath, [path.join(repo, 'scripts/meta-db/seed-screen-check-user.mjs'), ...args],
    { cwd: repo, env: { ...process.env, CRM_SCREEN_CHECK_PASSWORD: password, CRM_SCREEN_CHECK_LOGIN: LOGIN }, encoding: 'utf8' });
  let server, cfg, conn, log = '', seeded = false;
  try {
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return conn.summary; });
    await step('own account of company -1 (random password)', async () => {
      const r = seed([]);
      seeded = true;
      if (r.status !== 0) throw new Error(`seed-screen-check-user failed: ${plain(r.stdout).split('\n').filter(l => l.includes('FAIL')).join(' | ').slice(0, 300)}`);
    });
    const port = await freePort(), base = `http://127.0.0.1:${port}`;
    await step('start the built server on a free port; it reports the database as up', async () => {
      const c = conn.config, jwt = () => crypto.randomBytes(32).toString('hex');
      server = spawn(process.execPath, [path.join(repo, 'backend/dist/src/main.js')], {
        cwd: path.join(repo, 'backend'), stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, NODE_ENV: 'development', PORT: String(port), CRM_DB_SERVER: c.host, CRM_DB_PORT: String(c.port), CRM_DB_DATABASE: c.database,
          CRM_DB_USER: c.user, CRM_DB_PASSWORD: c.password, CRM_DB_ENCRYPT: c.ssl ? 'true' : 'false', JWT_ACCESS_SECRET: jwt(), JWT_REFRESH_SECRET: jwt() },
      });
      server.stdout.on('data', d => { log += d; });
      server.stderr.on('data', d => { log += d; });
      for (let i = 0; i < 120; i += 1) {
        if (server.exitCode !== null) throw new Error(`the server stopped: ${plain(log).trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`);
        try { const r = await fetch(`${base}/api/health/ready`); if (r.ok && (await r.json()).database === 'up') return { port }; } catch { /* not listening yet */ }
        await sleep(500);
      }
      throw new Error('the server did not become ready in 60 seconds');
    });
    const token = await step('sign in over HTTP', async () => {
      const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginId: LOGIN, password }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok || typeof body.accessToken !== 'string') throw new Error(`sign-in answered ${r.status}`);
      secrets.push(body.accessToken);
      return body.accessToken;
    });
    delete steps[steps.length - 1].detail;
    await step('every GET route without a path value answers without a database error', async () => {
      const routes = [...new Set([...plain(log).matchAll(/Mapped \{(\/[^,}]*), GET\}/g)].map(m => m[1]).filter(r => !r.includes(':') && !r.includes('*')))].sort();
      if (routes.length < 20) throw new Error(`only ${routes.length} routes were read from the server log`);
      const byStatus = {};
      for (const route of routes) {
        const r = await fetch(base + route, { headers: { authorization: `Bearer ${token}` } }).catch(() => ({ status: 0 }));
        byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
        if (r.body) await r.arrayBuffer().catch(() => undefined);
      }
      await sleep(300);
      const errors = [...new Set(plain(log).split('\n').map(l => DB_ERROR.exec(l)?.[1]).filter(Boolean))];
      const listed = errors.filter(e => NO_DEFINITION.test(e)), other = errors.filter(e => !NO_DEFINITION.test(e));
      if (other.length) throw new Error(`database errors: ${other.join(' | ').slice(0, 600)}`);
      return { routes: routes.length, byStatus, tablesWithoutDefinition: listed.map(e => /"(\w+)"/.exec(e)[1]).sort() };
    });
  } catch { /* recorded in steps */ } finally {
    if (server && server.exitCode === null) { server.kill(); await sleep(300); }
    if (seeded) await step('turn the account off again', async () => {
      const backendRequire = createRequire(path.join(repo, 'backend/package.json')), pgSql = backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js'));
      const pool = await openPool(backendRequire, pgSql, conn.config);
      try { await transactional(pool, pgSql).transaction(async q => { for (const text of OFF_SQL) await q(text, { login: LOGIN }); }); } finally { await pool.close().catch(() => undefined); }
    }).catch(() => undefined);
  }
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name.startsWith('every GET route')) ? 'PASS' : 'FAIL';
  writeResult(repo, 'server-smoke', { kind: 'REAL', check: 'F13a server over HTTP on PostgreSQL', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
