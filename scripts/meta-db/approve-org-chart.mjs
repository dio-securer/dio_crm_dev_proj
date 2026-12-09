#!/usr/bin/env node
// F3-2: the owner approves one PENDING org chart snapshot (taken after an ERP import), after reading who would see more.
// Same connection settings as the other scripts (settings.mjs). Usage: node scripts/meta-db/approve-org-chart.mjs <snapshot id>
// Only the newest PENDING snapshot of its company can be approved. Result: .guard/real-db/org-chart-approve-<time>.json.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { errorLine, openPool, transactional, writeResult } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function main() {
  const started = new Date().toISOString();
  const steps = [], secrets = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, '', secrets) }); throw e; }
  };
  let pool, cfg;
  try {
    const raw = process.argv[2] ?? '';
    const id = await step('snapshot id', async () => { if (!/^[1-9][0-9]{0,14}$/.test(raw)) throw new Error('give the snapshot id: node scripts/meta-db/approve-org-chart.mjs <id>'); return Number(raw); });
    let conn;
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return conn.summary; });
    const backendRequire = createRequire(path.join(repo, 'backend/package.json'));
    await step('connect', async () => { pool = await openPool(backendRequire, backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js')), conn.config); });
    const db = transactional(pool, backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js')));
    const snaps = new (backendRequire(path.join(repo, 'backend/dist/src/database/org-chart-snapshots.js')).OrgChartSnapshots)(db);
    await step('approve', async () => {
      const s = await snaps.approve(id, 'owner (approve-org-chart.mjs)');
      for (const w of s.widenings) console.log(`  ${w.user} now sees: ${w.gained.join(', ')}`);
      return { id: s.id, companyId: s.companyId, status: s.status, widenings: s.widenings };
    });
  } catch { /* recorded in steps */ } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name === 'approve') ? 'PASS' : 'FAIL';
  writeResult(repo, 'org-chart-approve', { kind: 'REAL', check: 'F3-2 org chart snapshot approval', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
main();
