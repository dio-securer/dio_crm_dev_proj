#!/usr/bin/env node
// F3 real-database check (owner's PC): the hierarchy, lead conversion and change history through the engine API on the
// synthetic company -1 (the virtual ERP organisation). Needs seed-virtual-erp-org.mjs first and an APPROVED org chart
// snapshot (approve-org-chart.mjs). Uses only synthetic actors of company -1 and deletes the records it created and
// their change rows at the end. Creates only crm_meta_*, crm_obj_* and crm_record_change tables (idempotent).
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f3-check.mjs
// If the published metadata is older than the repository's, the repository metadata is published first. A publish that
// widens access is acknowledged only for widenings declared word for word in guard-raises.json (P6), as in F2-3.
// Result: .guard/real-db/f3-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { declaredWidenings, errorLine, readMetadata, transactional, writeResult } from './db.mjs';
import { MSNODESQLV8_HELP, secretsOf, settingsFrom } from './settings.mjs';

const COMPANY = -1;
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const backendRequire = createRequire(path.join(repo, 'backend/package.json'));
const dist = rel => backendRequire(path.join(repo, 'backend/dist/src', rel));
const contracts = createRequire(path.join(repo, 'packages/contracts/package.json'))(path.join(repo, 'packages/contracts/dist/metadata/index.js'));
const must = (ok, text) => { if (!ok) throw new Error(text); };
const expectCode = async (work, status, code) => {
  try { await work(); } catch (e) { if (e.status === status && (!code || e.code === code)) return { refused: `${status} ${e.code}` }; throw e; }
  throw new Error(`expected ${status} ${code ?? ''}, but it was accepted`);
};
const sameFiles = (a, b) => JSON.stringify([...a].sort((x, y) => (x.path < y.path ? -1 : 1))) === JSON.stringify([...b].sort((x, y) => (x.path < y.path ? -1 : 1)));

/** A branch head, a salesperson of that branch and a salesperson outside it, from the approved chart. */
export function pickPeople(chart) {
  const heads = new Map(chart.units.filter(u => u.headUserId).map(u => [u.id, u.headUserId]));
  const under = id => { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const u of chart.units) if (u.parentId && out.has(u.parentId) && !out.has(u.id)) { out.add(u.id); grew = true; } } return out; };
  for (const m of chart.members) {
    const head = heads.get(m.unitId);
    if (!head || head === m.userId) continue;
    const inside = under(m.unitId);
    const outsider = chart.members.find(x => !inside.has(x.unitId) && x.userId !== head);
    if (outsider) return { head, rep: m.userId, outsider: outsider.userId, unit: m.unitId };
  }
  return undefined;
}

async function main() {
  const started = new Date().toISOString();
  const steps = [], secrets = [], created = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, e.errors?.length ? ` ${JSON.stringify(e.errors)}` : '', secrets) }); throw e; }
  };
  let pool, db, cfg;
  try {
    let conn;
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return { ...conn.summary, company: COMPANY }; });
    const sql = await step('load driver', async () => {
      try { return backendRequire(conn.driverModule); } catch (e) { if (conn.driverModule !== 'mssql') console.error(MSNODESQLV8_HELP); throw new Error(`cannot load ${conn.driverModule}: ${e.message.split('\n')[0]}`); }
    });
    delete steps[steps.length - 1].detail;
    const meta = dist('database/crm-meta-version-store.js');
    const { SqlObjectRecords } = dist('database/crm-obj-store.js');
    const { EngineRecords } = dist('modules/engine-api/engine-records.js');
    const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
    const { OrgChartSnapshots } = dist('database/org-chart-snapshots.js');
    const engine = backendRequire('@dio-crm/engine');
    await step('connect', async () => { pool = await new sql.ConnectionPool(conn.config).connect(); });
    db = transactional(sql, pool, dist('database/sql-params.js').bindParams);
    await step('apply crm_meta schema', () => meta.applyCrmMetaSchema(db));
    await step('publish the repository metadata if it is not what is published', async () => {
      const svc = new engine.MetadataVersions(new meta.SqlMetaVersionStore(db)), files = readMetadata(repo), actor = 'f3-real-db-check';
      const now = await svc.published();
      if (now && sameFiles(now.files, files)) return { id: now.id, publishedHere: false };
      const id = await svc.stage(files, actor, 'F3 check: repository metadata');
      try { return { id: (await svc.publish(id, actor)).id, publishedHere: true }; } catch (e) {
        if (e.code !== 'INCOMPATIBLE' || !e.widenings?.length || e.widenings.length !== e.issues.length) throw e;
        const keys = new Set(declaredWidenings(repo).map(contracts.wideningKey));
        const undeclared = e.widenings.filter(w => !keys.has(contracts.wideningKey(w)));
        if (undeclared.length) { e.message = `${e.message} (${undeclared.length} widening(s) not declared in guard-raises.json: ${undeclared.map(w => w.to.role ?? w.to.kind).join(', ')})`; throw e; }
        return { id: (await svc.publish(id, actor, { acknowledged: e.widenings })).id, publishedHere: true, acknowledged: e.widenings.length };
      }
    });
    const charts = new OrgChartSnapshots(db);
    const chart = await step('approved org chart of company -1', async () => {
      const c = await charts.approved(COMPANY);
      must(c, 'no approved org chart snapshot for company -1: run seed-virtual-erp-org.mjs, then approve-org-chart.mjs <id>');
      return c;
    });
    steps[steps.length - 1].detail = { units: chart.units.length, members: chart.members.length };
    const people = await step('pick a branch head, a salesperson of the branch and one outside it', async () => {
      const p = pickPeople(chart); must(p, 'the chart has no branch with a head, a member and someone outside'); return p;
    });
    const api = new EngineRecords(new PublishedModels(sqlPublishedPorts(db)), new SqlObjectRecords(db), undefined, charts);
    const who = (userId, role) => ({ companyId: COMPANY, actor: { userId, roles: [role], permissions: [], memberIds: [], unitIds: [] } });
    const rep = who(people.rep, 'SALES_REP'), head = who(people.head, 'BRANCH_MANAGER'), outsider = who(people.outsider, 'SALES_REP');
    const lead = await step('salesperson creates a lead (owner filled)', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F3 check ${started}`, status: 'NEW', keyman_surname: 'Check' });
      created.push(['lead', r.id]);
      must(r.values.owner_name === people.rep, `owner is ${r.values.owner_name}`);
      return { id: r.id };
    });
    await step('hierarchy: the branch head sees it', async () => { must((await api.get(head, 'lead', lead.id)).id === lead.id, 'head cannot read it'); });
    await step('hierarchy: a salesperson outside the branch does not', () => expectCode(() => api.get(outsider, 'lead', lead.id), 404, 'RECORD_NOT_FOUND'));
    // With the lead workflow on (F4-3), conversion runs from KEYMAN_MEETING only: move the lead there first.
    await step('workflow: the salesperson moves the lead to first visit, then key person meeting', async () => {
      for (const key of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, key, {});
      const s = (await api.get(rep, 'lead', lead.id)).values.status;
      must(s === 'KEYMAN_MEETING', `status is ${s}`);
    });
    const conv = await step('conversion: the salesperson converts the lead', async () => {
      const r = await api.action(rep, 'lead', lead.id, 'convert', {});
      for (const step of ['account', 'contact', 'opportunity']) if (r.created[step]) created.push([step, r.created[step]]);
      must(r.values.status === 'CONVERTED', `status is ${r.values.status}`);
      must(r.values.converted_opportunity === r.created.opportunity, 'lead does not point at the opportunity');
      return r.created;
    });
    await step('conversion: a second run is refused (409)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'convert', {}), 409, 'ACTION_CONDITION'));
    await step('conversion: the branch head sees the new opportunity; the outsider does not', async () => {
      must((await api.get(head, 'opportunity', conv.opportunity)).values.source_lead === lead.id, 'opportunity does not name the lead');
      return expectCode(() => api.get(outsider, 'opportunity', conv.opportunity), 404);
    });
    await step('conversion: the outsider cannot point a contact at that account (400)', () => expectCode(() => api.create(outsider, 'contact', { account: conv.account, surname: 'x' }), 400, 'INVALID_RECORD'));
    await step('history: the lead shows NEW, FIRST_VISIT, KEYMAN_MEETING, CONVERTED, by the salesperson', async () => {
      const h = await api.history(rep, 'lead', lead.id);
      const status = h.changes.filter(c => c.field === 'status');
      must(JSON.stringify(status.map(c => c.to)) === JSON.stringify(['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONVERTED']), `status history ${JSON.stringify(status)}`);
      must(status.every(c => c.by === people.rep), 'changed_by is not the salesperson');
      return { changes: h.changes.length };
    });
    await step('history: closed to the outsider', () => expectCode(() => api.history(outsider, 'lead', lead.id), 404, 'RECORD_NOT_FOUND'));
  } catch { /* recorded in steps */ } finally {
    if (db && created.length) {
      await step('delete only the records this run created, and their change rows', async () => {
        let deleted = 0;
        await db.transaction(async q => {
          // The live physical table of each object comes from the name map (a renamed or reused name may be _r2 …).
          const live = new Map((await q("SELECT [name_key], [physical] FROM dbo.[crm_meta_obj_name] WHERE [scope] = N'' AND [retired] IS NULL", {})).recordset.map(r => [r.name_key, r.physical]));
          for (const [object, id] of created) {
            const table = live.get(object);
            must(typeof table === 'string' && /^crm_obj_[a-z0-9_]{1,100}$/.test(table), `no live table for ${object}`);
            const p = { company: COMPANY, id: Number(id), table };
            await q('DELETE FROM dbo.[crm_record_change] WHERE [company_id] = @company AND [record_table] = @table AND [record_id] = @id', p).catch(() => undefined);
            const r = await q(`DELETE FROM dbo.[${table}] WHERE [company_id] = @company AND [id] = @id`, p);
            deleted += r.rowsAffected?.[0] ?? 0;
          }
        });
        return { deleted, records: created.length };
      }).catch(() => undefined);
    }
    if (pool) await pool.close().catch(() => undefined);
  }
  const reached = steps.some(s => s.name.startsWith('history: closed'));
  const verdict = steps.length > 0 && steps.every(s => s.ok) && reached ? 'PASS' : 'FAIL';
  writeResult(repo, 'f3-check', { kind: 'REAL', check: 'F3 hierarchy, conversion and history on company -1', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
