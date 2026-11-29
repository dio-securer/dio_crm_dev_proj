#!/usr/bin/env node
// F3-1: puts the virtual domestic sales organisation into the real DB as if the ERP had sent it (owner decision
// 2026-11-29: the ERP connection comes later; for now virtual data is assumed to have arrived from the ERP).
// The feed is built from metadata/security/org/<chart>.json (the same units, heads and salespeople) and written by the
// backend's ERP import (backend/src/database/erp-org-import.ts) into crm_organization, crm_user and crm_org_head.
// Only a NEGATIVE company id is accepted (default -1, the chart's own company): no real company has one. The synthetic
// company row is made if missing. Running it again changes nothing (MERGE on the company and the ERP code).
//
// Windows PowerShell (owner's PC):
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/seed-virtual-erp-org.mjs
// Then it takes an org chart snapshot (F3-2). If anyone would see more people (always the first time), the snapshot is
// PENDING and the engine keeps using the metadata chart until the owner approves it with approve-org-chart.mjs.
// Result: .guard/real-db/virtual-erp-org-<time>.json (kind REAL). Exit code 0 only on PASS.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { errorLine, transactional, writeResult } from './db.mjs';
import { MSNODESQLV8_HELP, secretsOf, settingsFrom } from './settings.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = ['DOMESTIC', 'REGION', 'DIVISION', 'BRANCH'];

/** The ERP-shaped feed for a chart: unit ids become ERP org codes, user ids become ERP user codes and logins. */
export function feedFromChart(chart, companyId = chart.companyId) {
  if (!Number.isSafeInteger(companyId) || companyId >= 0) throw new Error('the virtual ERP organisation needs a negative company id');
  const byId = new Map(chart.units.map(u => [u.id, u]));
  const depth = u => { let d = 0; for (let at = u; at.parentId !== undefined; at = byId.get(at.parentId)) d += 1; return d; };
  const people = new Map();
  for (const m of chart.members) people.set(m.userId, { erpUserCode: m.userId, name: m.name ?? m.userId, erpOrgCode: m.unitId, loginId: m.userId });
  for (const u of chart.units) {
    if (u.headUserId && !people.has(u.headUserId)) people.set(u.headUserId, { erpUserCode: u.headUserId, name: `${u.name} (${u.headUserId})`, erpOrgCode: u.id, loginId: u.headUserId });
  }
  return {
    companyId,
    units: chart.units.map(u => ({
      erpOrgCode: u.id, name: u.name, type: TYPES[Math.min(depth(u), TYPES.length - 1)],
      ...(u.parentId !== undefined ? { parentErpOrgCode: u.parentId } : {}),
      ...(u.headUserId ? { headErpUserCode: u.headUserId } : {}),
    })),
    people: [...people.values()],
  };
}

export function readChart(key = 'virtual_domestic_sales') {
  return JSON.parse(fs.readFileSync(path.join(repo, 'metadata/security/org', `${key}.json`), 'utf8'));
}

const COMPANY_SQL = `IF NOT EXISTS (SELECT 1 FROM dbo.crm_company WHERE company_id = @company)
BEGIN
  SET IDENTITY_INSERT dbo.crm_company ON;
  BEGIN TRY
    INSERT INTO dbo.crm_company (company_id, company_code, company_name) VALUES (@company, @code, @name);
  END TRY
  BEGIN CATCH
    SET IDENTITY_INSERT dbo.crm_company OFF;
    THROW;
  END CATCH
  SET IDENTITY_INSERT dbo.crm_company OFF;
END`;

async function main() {
  const started = new Date().toISOString();
  const steps = [], secrets = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, e.issues?.length ? ` ${e.issues.map(i => `${i.code}@${i.at}`).join(',')}` : '', secrets) }); throw e; }
  };
  let pool, cfg;
  try {
    let conn;
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return conn.summary; });
    const backendRequire = createRequire(path.join(repo, 'backend/package.json'));
    const sql = await step('load driver', async () => {
      try { return backendRequire(conn.driverModule); } catch (e) {
        if (conn.driverModule !== 'mssql') console.error(MSNODESQLV8_HELP);
        throw new Error(`cannot load ${conn.driverModule}: ${e.message.split('\n')[0]}`);
      }
    });
    delete steps[steps.length - 1].detail;
    const erp = backendRequire(path.join(repo, 'backend/dist/src/database/erp-org-import.js'));
    const feed = await step('feed from metadata chart', async () => {
      const f = feedFromChart(readChart());
      const issues = erp.checkErpOrgFeed(f);
      if (issues.length) throw Object.assign(new Error('feed has problems'), { issues });
      return f;
    });
    await step('connect', async () => { pool = await new sql.ConnectionPool(conn.config).connect(); });
    const db = transactional(sql, pool, backendRequire(path.join(repo, 'backend/dist/src/database/sql-params.js')).bindParams);
    await step('synthetic company', () => db.transaction(q => q(COMPANY_SQL, { company: feed.companyId, code: `VIRTUAL${feed.companyId}`, name: `VIRTUAL ${feed.companyId}` })).then(() => ({ companyId: feed.companyId })));
    const first = await step('import feed', () => erp.importErpOrgFeed(db, feed));
    await step('import again changes nothing', async () => {
      const again = await erp.importErpOrgFeed(db, feed);
      if (again.deactivatedUnits || again.deactivatedPeople) throw new Error(`second import deactivated ${again.deactivatedUnits} units, ${again.deactivatedPeople} people`);
      return again;
    });
    await step('rows read back', () => db.transaction(async q => {
      const orgs = (await q(erp.ORG_ROWS_SQL.orgs, { company: feed.companyId })).recordset.filter(r => r.is_active);
      const users = (await q(erp.ORG_ROWS_SQL.users, { company: feed.companyId })).recordset.filter(r => r.is_active);
      const heads = (await q(erp.ORG_ROWS_SQL.heads, { company: feed.companyId })).recordset;
      if (orgs.length !== first.units || users.length !== first.people || heads.length !== first.heads) {
        throw new Error(`read back ${orgs.length} units, ${users.length} people, ${heads.length} heads; expected ${first.units}, ${first.people}, ${first.heads}`);
      }
      return { units: orgs.length, people: users.length, heads: heads.length };
    }));
    // F3-2: the chart is used only through an approved snapshot. A widening snapshot stays PENDING for the owner.
    await step('org chart snapshot', async () => {
      const snaps = new (backendRequire(path.join(repo, 'backend/dist/src/database/org-chart-snapshots.js')).OrgChartSnapshots)(db);
      const s = await snaps.take(feed.companyId, 'seed-virtual-erp-org');
      if (s.status === 'PENDING') console.log(`[meta-db] org chart snapshot ${s.id} is PENDING (${s.widenings.length} people would see more). Approve it with: node scripts/meta-db/approve-org-chart.mjs ${s.id}`);
      return { id: s.id, status: s.status, widenings: s.widenings.length };
    });
  } catch { /* recorded in steps */ } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name === 'rows read back') ? 'PASS' : 'FAIL';
  writeResult(repo, 'virtual-erp-org', { kind: 'REAL', check: 'F3-1 virtual ERP organisation import', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
