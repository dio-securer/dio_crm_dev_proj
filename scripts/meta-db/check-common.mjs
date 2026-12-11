// Shared parts of the real-database flow checks on company -1 (run-f4-check.mjs, run-f5-check.mjs): settings, driver,
// connection, crm_meta schema, publishing the repository metadata when it is not what is published (widenings only as
// declared in guard-raises.json, P6), the approved org chart, the engine API, the people of the flow, the cleanup of what
// the run created, and the result file. The password is never printed or stored (settings.mjs, errorLine).
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { declaredWidenings, errorLine, openPool, readMetadata, transactional, writeResult } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const PG_SQL = () => backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js'));

export const COMPANY = -1;
export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const backendRequire = createRequire(path.join(repo, 'backend/package.json'));
export const dist = rel => backendRequire(path.join(repo, 'backend/dist/src', rel));
export const contracts = createRequire(path.join(repo, 'packages/contracts/package.json'))(path.join(repo, 'packages/contracts/dist/metadata/index.js'));
export const must = (ok, text) => { if (!ok) throw new Error(text); };
export const same = (a, b, what) => must(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
export const expectCode = async (work, status, code) => {
  try { await work(); } catch (e) { if (e.status === status && (!code || e.code === code)) return { refused: `${status} ${e.code}` }; throw e; }
  throw new Error(`expected ${status} ${code ?? ''}, but it was accepted`);
};
const sameFiles = (a, b) => JSON.stringify([...a].sort((x, y) => (x.path < y.path ? -1 : 1))) === JSON.stringify([...b].sort((x, y) => (x.path < y.path ? -1 : 1)));

/** The steps of one run: each step is recorded with its detail or its error line (secrets blanked). */
export function stepper() {
  const steps = [], secrets = [];
  const step = async (name, fn) => {
    try { const detail = await fn(); steps.push({ name, ok: true, ...(detail ? { detail } : {}) }); return detail; }
    catch (e) { steps.push({ name, ok: false, error: errorLine(e, e.errors?.length ? ` ${JSON.stringify(e.errors)}` : '', secrets) }); throw e; }
  };
  return { steps, secrets, step };
}

/**
 * A branch head, a salesperson of that branch, a salesperson outside it, and the head of the unit above the branch
 * (who decides what the branch head asks: owner decision 1 of F5), from the approved chart.
 */
export function pickApprovalPeople(chart) {
  const heads = new Map(chart.units.filter(u => u.headUserId).map(u => [u.id, u.headUserId]));
  const parent = new Map(chart.units.map(u => [u.id, u.parentId]));
  const under = id => { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const u of chart.units) if (u.parentId && out.has(u.parentId) && !out.has(u.id)) { out.add(u.id); grew = true; } } return out; };
  for (const m of chart.members) {
    const head = heads.get(m.unitId), upper = heads.get(parent.get(m.unitId));
    if (!head || head === m.userId || !upper || upper === head || upper === m.userId) continue;
    const inside = under(m.unitId);
    const outsider = chart.members.find(x => !inside.has(x.unitId) && x.userId !== head && x.userId !== upper);
    if (outsider) return { head, rep: m.userId, outsider: outsider.userId, upper, unit: m.unitId, upperUnit: parent.get(m.unitId) };
  }
  return undefined;
}

/**
 * The first half of every check (F6-5 split it out): settings, driver, connection, crm_meta schema, and the repository
 * metadata published when it is not what is published. Fills `ctx` (cfg, pool, db). Returns the engine, the version store
 * module and the database.
 */
export async function connectAndPublish(step, secrets, ctx, { actor, note, recover }) {
  let conn;
  ctx.cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return { ...conn.summary, company: COMPANY }; });
  await step('load driver', async () => { backendRequire(conn.driverModule); });
  const steps = ctx.steps;
  delete steps[steps.length - 1].detail;
  const meta = dist('database/crm-meta-version-store.js');
  const engine = backendRequire('@dio-crm/engine');
  await step('connect', async () => { ctx.pool = await openPool(backendRequire, PG_SQL(), conn.config); });
  const db = ctx.db = transactional(ctx.pool, PG_SQL());
  await step('apply crm_meta schema', () => meta.applyCrmMetaSchema(db));
  // A check that stopped before its own rollback may have left its version published (F8 run of 2026-12-02); `recover`
  // returns those versions, and only those, before the repository metadata is compared.
  if (recover) await step('roll back what an earlier run of this check left published', () => recover(new engine.MetadataVersions(new meta.SqlMetaVersionStore(db))));
  await step('publish the repository metadata if it is not what is published', async () => {
    const svc = new engine.MetadataVersions(new meta.SqlMetaVersionStore(db)), files = readMetadata(repo);
    const now = await svc.published();
    if (now && sameFiles(now.files, files)) return { id: now.id, publishedHere: false };
    const id = await svc.stage(files, actor, note);
    try { return { id: (await svc.publish(id, actor)).id, publishedHere: true }; } catch (e) {
      if (e.code !== 'INCOMPATIBLE' || !e.widenings?.length || e.widenings.length !== e.issues.length) throw e;
      const keys = new Set(declaredWidenings(repo).map(contracts.wideningKey));
      const undeclared = e.widenings.filter(w => !keys.has(contracts.wideningKey(w)));
      if (undeclared.length) { e.message = `${e.message} (${undeclared.length} widening(s) not declared in guard-raises.json: ${undeclared.map(w => w.to.role ?? w.to.kind).join(', ')})`; throw e; }
      return { id: (await svc.publish(id, actor, { acknowledged: e.widenings })).id, publishedHere: true, acknowledged: e.widenings.length };
    }
  });
  return { engine, meta, db };
}

/**
 * Connects and prepares a check; fills `ctx` as it goes (cfg, pool, db) so the caller's finally can clean up and close.
 * Returns the engine API with the approved chart and the people names source, the chart and the backend modules.
 */
export async function openCheck(step, secrets, ctx, { actor, note, recover, codes }) {
  const { engine, db } = await connectAndPublish(step, secrets, ctx, { actor, note, recover });
  const { SqlObjectRecords } = dist('database/crm-obj-store.js');
  const { EngineRecords } = dist('modules/engine-api/engine-records.js');
  const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
  const { OrgChartSnapshots } = dist('database/org-chart-snapshots.js');
  const { CrmPeople } = dist('database/crm-people.js');
  const charts = new OrgChartSnapshots(db);
  const chart = await step('approved org chart of company -1', async () => {
    const c = await charts.approved(COMPANY);
    must(c, 'no approved org chart snapshot for company -1: run seed-virtual-erp-org.mjs, then approve-org-chart.mjs <id>');
    return c;
  });
  ctx.steps[ctx.steps.length - 1].detail = { units: chart.units.length, members: chart.members.length };
  const people = await step('pick a branch head, a salesperson of the branch, one outside it and the head above the branch', async () => {
    const p = pickApprovalPeople(chart); must(p, 'the chart has no branch with a head, a member, a head above and someone outside'); return p;
  });
  const api = new EngineRecords(new PublishedModels(sqlPublishedPorts(db)), new SqlObjectRecords(db), undefined, charts, new CrmPeople(db), codes);
  const who = (userId, role) => ({ companyId: COMPANY, actor: { userId, roles: [role], permissions: [], memberIds: [], unitIds: [] } });
  return { api, chart, people, who, engine };
}

/**
 * Deletes only what the run created: for each created record, its notifications, the steps and requests of its approvals,
 * its change rows, then the record. Tables that were never made are skipped.
 */
export async function deleteCreated(step, db, created) {
  return step('delete only what this run created: records, approval requests and steps, notifications, change rows', async () => {
    const counts = { records: 0, requests: 0, steps: 0, notifications: 0, changes: 0 };
    const n = r => r.rowsAffected?.reduce((a, b) => a + b, 0) ?? 0;
    const present = new Set();
    const byRecord = 'company_id = @company AND record_table = @table AND record_id = @id';
    await db.transaction(async q => {
      // The live physical table of each object comes from the name map (a renamed or reused name may be _r2 …).
      const live = new Map((await q("SELECT name_key, physical FROM crm_meta_obj_name WHERE scope = '' AND retired IS NULL", {})).recordset.map(r => [r.name_key, r.physical]));
      for (const t of ['crm_engine_notification', 'crm_approval_step', 'crm_approval_request', 'crm_record_change']) if ((await q('SELECT to_regclass(@t) IS NOT NULL AS there', { t })).recordset[0].there) present.add(t);
      const ifTable = async (table, statement, p) => (present.has(table) ? n(await q(statement, p)) : 0);
      for (const [object, id] of created) {
        const table = live.get(object);
        must(typeof table === 'string' && /^crm_obj_[a-z0-9_]{1,100}$/.test(table), `no live table for ${object}`);
        const p = { company: COMPANY, id: Number(id), table };
        counts.notifications += await ifTable('crm_engine_notification', `DELETE FROM crm_engine_notification WHERE ${byRecord}`, p);
        counts.steps += await ifTable('crm_approval_step', `DELETE FROM crm_approval_step WHERE company_id = @company AND request_id IN (SELECT id FROM crm_approval_request WHERE ${byRecord})`, p);
        counts.requests += await ifTable('crm_approval_request', `DELETE FROM crm_approval_request WHERE ${byRecord}`, p);
        counts.changes += await ifTable('crm_record_change', `DELETE FROM crm_record_change WHERE ${byRecord}`, p);
        counts.records += n(await q(`DELETE FROM "${table}" WHERE company_id = @company AND id = @id`, p));
      }
    });
    return { ...counts, created: created.length };
  }).catch(() => undefined);
}

/** Writes the REAL result file; PASS only when every step passed and the last expected step was reached. */
export function finish(prefix, check, { steps, started, cfg, reached }) {
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name.startsWith(reached)) ? 'PASS' : 'FAIL';
  writeResult(repo, prefix, { kind: 'REAL', check, verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
