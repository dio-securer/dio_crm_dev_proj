#!/usr/bin/env node
// F4 real-database check (owner's PC): the lead workflow through the engine API on the synthetic company -1 (the virtual
// ERP organisation): actions along the transitions, direct state edits and wrong-state actions refused, exclusion with a
// reason, a revert by the branch head (not by the salesperson), the actions available in each state, and the change
// history. Needs seed-virtual-erp-org.mjs first and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3.
// Uses only synthetic actors of company -1 and deletes the records it created and their change rows at the end.
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f4-check.mjs
// If the published metadata is older than the repository's, the repository metadata is published first. A publish that
// widens access is acknowledged only for widenings declared word for word in guard-raises.json (P6), as in F2-3.
// Result: .guard/real-db/f4-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { declaredWidenings, errorLine, readMetadata, transactional, writeResult } from './db.mjs';
import { MSNODESQLV8_HELP, secretsOf, settingsFrom } from './settings.mjs';
import { pickPeople } from './run-f3-check.mjs';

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
      const svc = new engine.MetadataVersions(new meta.SqlMetaVersionStore(db)), files = readMetadata(repo), actor = 'f4-real-db-check';
      const now = await svc.published();
      if (now && sameFiles(now.files, files)) return { id: now.id, publishedHere: false };
      const id = await svc.stage(files, actor, 'F4 check: repository metadata');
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
    const rep = who(people.rep, 'SALES_REP'), head = who(people.head, 'BRANCH_MANAGER');
    const keys = async (actor, id) => (await api.available(actor, 'lead', id)).actions.sort();
    const same = (a, b, what) => must(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
    const state = async id => (await api.get(rep, 'lead', id)).values.status;
    const lead = await step('salesperson creates a lead: it starts in NEW', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F4 check ${started}`, keyman_surname: 'Check' });
      created.push(['lead', r.id]);
      same(r.values.status, 'NEW', 'status');
      return { id: r.id };
    });
    await step('available in NEW: exclude, to_first_visit', async () => same(await keys(rep, lead.id), ['exclude', 'to_first_visit'], 'available'));
    await step('a direct status change is refused (400)', () => expectCode(() => api.update(rep, 'lead', lead.id, { status: 'KEYMAN_MEETING' }), 400, 'STATE_CHANGE_NEEDS_ACTION'));
    await step('an action whose condition does not hold is refused (409)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {}), 409, 'ACTION_CONDITION'));
    await step('convert from NEW is refused by the workflow (400)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'convert', {}), 400, 'TRANSITION_NOT_ALLOWED'));
    await step('to_first_visit: NEW -> FIRST_VISIT', async () => same((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status, 'FIRST_VISIT', 'status'));
    await step('the salesperson may not revert (403)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check' }), 403, 'ACTION_DENIED'));
    await step('available to the branch head in FIRST_VISIT includes revert_to_new', async () => same(await keys(head, lead.id), ['exclude', 'revert_to_new', 'to_keyman_meeting'], 'available'));
    await step('the branch head reverts to NEW with a reason', async () => {
      const r = await api.action(head, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check revert' });
      same([r.values.status, r.values.status_change_reason], ['NEW', 'F4 check revert'], 'status and reason');
    });
    await step('to_first_visit, to_keyman_meeting: NEW -> FIRST_VISIT -> KEYMAN_MEETING', async () => {
      for (const key of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, key, {});
      same(await state(lead.id), 'KEYMAN_MEETING', 'status');
    });
    await step('available in KEYMAN_MEETING: convert, exclude', async () => same(await keys(rep, lead.id), ['convert', 'exclude'], 'available'));
    await step('convert: KEYMAN_MEETING -> CONVERTED', async () => {
      const r = await api.action(rep, 'lead', lead.id, 'convert', {});
      for (const s of ['account', 'contact', 'opportunity']) if (r.created[s]) created.push([s, r.created[s]]);
      same(r.values.status, 'CONVERTED', 'status');
    });
    await step('nothing is available on a converted lead', async () => same(await keys(head, lead.id), [], 'available'));
    const other = await step('a second lead for the exclusion', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F4 check exclude ${started}` });
      created.push(['lead', r.id]);
      return { id: r.id };
    });
    await step('exclude with a blank reason is refused (400)', () => expectCode(() => api.action(rep, 'lead', other.id, 'exclude', { reason: '   ' }), 400, 'INVALID_ACTION_INPUT'));
    await step('exclude with a reason: NEW -> CONTACT_EXCLUDED', async () => {
      const r = await api.action(rep, 'lead', other.id, 'exclude', { reason: 'F4 check exclude' });
      same([r.values.status, r.values.exclusion_reason], ['CONTACT_EXCLUDED', 'F4 check exclude'], 'status and reason');
    });
    await step('history: every status change with who made it', async () => {
      const status = (await api.history(rep, 'lead', lead.id)).changes.filter(c => c.field === 'status');
      same(status.map(c => c.to), ['NEW', 'FIRST_VISIT', 'NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONVERTED'], 'status history');
      same(status.map(c => c.by), [people.rep, people.rep, people.head, people.rep, people.rep, people.rep], 'changed by');
      const excluded = (await api.history(rep, 'lead', other.id)).changes.filter(c => c.field === 'status').map(c => c.to);
      same(excluded, ['NEW', 'CONTACT_EXCLUDED'], 'exclusion history');
      return { changes: status.length };
    });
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
  const reached = steps.some(s => s.name.startsWith('history: every status'));
  const verdict = steps.length > 0 && steps.every(s => s.ok) && reached ? 'PASS' : 'FAIL';
  writeResult(repo, 'f4-check', { kind: 'REAL', check: 'F4 lead workflow on company -1', verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
