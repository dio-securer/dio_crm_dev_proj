#!/usr/bin/env node
// F8 real-database check (owner's PC): the field editor on the real metadata version store and the record tables of the
// synthetic company -1. The repository's enum lead field lead_source takes a value (inflow_source, retired in F10, refuses one);
// the field editor refuses a non-admin and fields it must not hide; it adds a field on the published base, the publish
// adds its column, the engine writes and reads it; hiding it refuses a new value (FIELD_RETIRED) and keeps the stored one;
// showing it takes values again; rollbacks return the repository fields. Needs seed-virtual-erp-org.mjs and an APPROVED
// org chart snapshot (approve-org-chart.mjs), like F3-F7. Deletes, at the end, the records it created with their change
// rows. The published settings end as the repository's. Version rows and the added column stay (history; the column is
// never dropped, by design). Connection settings come from environment variables only; the password is never printed.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f8-check.mjs
// Result: .guard/real-db/f8-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ADMIN = { userId: 'f8-real-db-check', permissions: ['config.edit', 'config.publish.scope'] };
const KEY = 'f8_check_note';
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
/** Rolls back, newest first, the versions this check published and left (a run that stopped before its rollback). */
export async function rollBackOwn(versions, max = 5) {
  const rolled = [];
  for (let now = await versions.published(); now && now.createdBy === ADMIN.userId && now.note === 'F8 check' && rolled.length < max; now = await versions.published()) {
    rolled.push(now.id);
    await versions.rollback(ADMIN.userId);
  }
  return { rolledBack: rolled };
}
const ADD = { op: 'add', field: { key: KEY, type: 'text', maxLength: 200 }, labels: L('F8 check (ko)', 'F8 check'), place: [{ screen: 'detail', section: 'info' }] };

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const created = [], ctx = { steps };
  let versions;
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: ADMIN.userId, note: 'F8 check: repository metadata', recover: rollBackOwn });
    const meta = dist('database/crm-meta-version-store.js');
    versions = new engine.MetadataVersions(new meta.SqlMetaVersionStore(ctx.db));
    const fields = new engine.FieldAdmin(versions), admin = new engine.AdminVersions(versions);
    const rep = who(people.rep, 'SALES_REP');
    const refused = async (work, code) => { try { await work(); } catch (e) { if (e.code === code) return e; throw e; } throw new Error(`expected ${code}, but it was accepted`); };
    const stage = async changes => (await fields.stage('lead', { changes, baseVersionId: (await versions.published()).id, note: 'F8 check' }, ADMIN)).id;
    const columns = () => ctx.db.transaction(async q => (await q(`SELECT c.column_name AS name FROM information_schema.columns c
      WHERE c.table_schema = current_schema() AND c.table_name LIKE 'crm_obj_lead%' AND c.column_name LIKE 'f\\_${KEY}%'`)).recordset.map(r => r.name).sort());

    // F10 retired inflow_source (lead_source took its place, 8 choices): the stored value stays, a new one is refused.
    const base = await step('the repository enum field lead_source takes a value through the engine API; inflow_source is retired', async () => {
      const ui = await api.ui(rep, 'lead', 'en-US');
      same(ui.fields.find(f => f.key === 'lead_source')?.label, 'Lead source', 'label');
      const r = await api.create(rep, 'lead', { hospital_name: `F8 check ${started}`, lead_source: 'HIRA' });
      created.push(['lead', r.id]);
      same((await api.get(rep, 'lead', r.id)).values.lead_source, 'HIRA', 'lead_source');
      await expectCode(() => api.update(rep, 'lead', r.id, { lead_source: 'NOPE' }), 400, 'INVALID_RECORD');
      const e = await refused(() => api.update(rep, 'lead', r.id, { inflow_source: 'WEB' }), 'INVALID_RECORD');
      same(e.errors, [{ code: 'FIELD_RETIRED', field: 'inflow_source' }], 'inflow_source retired');
      return { id: (await versions.published()).id, lead: r.id };
    });
    await step('the field editor reads the lead fields (admin); a non-admin is refused', async () => {
      const m = await fields.read('lead', ADMIN, 'ko-KR');
      same(m.publishedVersionId, base.id, 'base');
      must(m.fields.some(f => f.key === 'lead_source' && f.options?.length === 8), 'lead_source with 8 choices');
      await refused(() => fields.read('lead', { userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
    });
    await step('hiding a used field (owner_name) or a required one (hospital_name) is refused with the reasons', async () => {
      const e = await refused(() => stage([{ op: 'hide', key: 'owner_name' }, { op: 'hide', key: 'hospital_name' }]), 'FIELD_EDIT_NOT_ALLOWED');
      must(e.refusals.some(r => r.reason === 'IN_USE') && e.refusals.some(r => r.reason === 'REQUIRED_HIDE'), JSON.stringify(e.refusals));
    });
    const before = await step('add a field on the published base, publish: its column is made, the engine writes and reads it', async () => {
      const had = await columns();
      const id = await stage([ADD]);
      same((await versions.version(id)).baseId, base.id, 'base_id');
      // F10: the lead fields and the detail screen are chunk files. The screen is written back whole, so a chunk whose text
      // differs only in form (CRLF in a Windows checkout) is listed too; what counts is which files, not how many chunks.
      const changed = [...new Set((await fields.changedFiles('lead', id, ADMIN)).map(f => f.path.replace(/\/[0-9]+\.json$/, '/*')))];
      same(changed, ['metadata/objects/lead/fields/*', 'metadata/objects/lead/screens/detail/*', 'metadata/terms/en-US/lead.json', 'metadata/terms/ko-KR/lead.json'], 'files');
      await admin.publish(id, ADMIN);
      same((await api.update(rep, 'lead', base.lead, { [KEY]: 'first' })).values[KEY], 'first', KEY);
      const now = await columns();
      must(now.length === had.length + 1, `one new column: before ${had.join(',')}, after ${now.join(',')}`);
      return { columns: now };
    });
    await step('hide it: a new value is refused (FIELD_RETIRED), the stored one is still read; show it: it takes values again', async () => {
      await admin.publish(await stage([{ op: 'hide', key: KEY }]), ADMIN);
      const e = await refused(() => api.update(rep, 'lead', base.lead, { [KEY]: 'second' }), 'INVALID_RECORD');
      same([e.status, e.errors], [400, [{ code: 'FIELD_RETIRED', field: KEY }]], 'refusal');
      same((await api.get(rep, 'lead', base.lead)).values[KEY], 'first', 'kept');
      await admin.publish(await stage([{ op: 'show', key: KEY }]), ADMIN);
      same((await api.update(rep, 'lead', base.lead, { [KEY]: 'second' })).values[KEY], 'second', 'shown');
      same(await columns(), before.columns, 'no new column for hide and show');
    });
    await step('roll back: the repository fields are published again', async () => {
      for (let i = 0; i < 3; i += 1) await admin.rollback(ADMIN);
      same((await versions.published()).id, base.id, 'restored');
      same((await fields.read('lead', ADMIN)).fields.some(f => f.key === KEY), false, 'no check field');
    });
  } catch {
    // A failed step must not leave this check's versions published: the next check would find the repository incompatible.
    if (versions) await step('roll back what this run left published', () => rollBackOwn(versions)).catch(() => undefined);
  } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f8-check', 'F8 field editor on company -1', { steps, started, cfg: ctx.cfg, reached: 'roll back: the repository fields' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
