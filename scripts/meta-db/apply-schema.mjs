#!/usr/bin/env node
// F13a: makes or updates the tables of a PostgreSQL database from database/postgres (migrations, then seeds, by file
// name). Every script can run again on a database that already has it, so this is safe to repeat after a pull.
// It makes no database and no account: database/postgres/setup/create-database.sql does that once, as the administrator.
// Connection settings as the other meta-db scripts (settings.mjs).
//
// Windows PowerShell:  pnpm build; node scripts/meta-db/apply-schema.mjs
// Result: .guard/real-db/apply-schema-<time>.json
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { errorLine, openPool, writeResult } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const root = path.join(repo, 'database/postgres');
export const schemaFiles = () => ['migrations', 'seeds'].flatMap(dir => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.sql')).sort().map(f => `${dir}/${f}`));

async function main() {
  const started = new Date().toISOString();
  const steps = [], secrets = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, '', secrets) }); throw e; }
  };
  let pool, cfg;
  try {
    let conn;
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return conn.summary; });
    const backendRequire = createRequire(path.join(repo, 'backend/package.json'));
    await step('connect', async () => { pool = await openPool(backendRequire, backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js')), conn.config); });
    for (const file of schemaFiles()) await step(file, async () => { await pool.query(fs.readFileSync(path.join(root, file), 'utf8')); });
    await step('read back: tables and companies', async () => {
      const tables = (await pool.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'")).rows[0].n;
      const companies = (await pool.query('SELECT company_code FROM crm_company ORDER BY company_id')).rows.map(r => r.company_code);
      return { tables, companies };
    });
  } catch { /* recorded in steps */ } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name.startsWith('read back')) ? 'PASS' : 'FAIL';
  writeResult(repo, 'apply-schema', { kind: 'REAL', check: 'F13a schema scripts', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
