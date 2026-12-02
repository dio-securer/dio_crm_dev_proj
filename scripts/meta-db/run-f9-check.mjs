#!/usr/bin/env node
// F9 real-database check (owner's PC): moving old leads into the engine lead on the synthetic company -1. It puts a few old
// leads into dbo.crm_lead of company -1 (a normal one owned by a salesperson of the approved chart, a converted one without
// an owner, one with an unknown state, a deleted one, one without a hospital name), then: a dry run writes nothing;
// a run creates two engine records with their links; the salesperson reads theirs through the engine API with the moved
// values; a second run finds both the same; a changed old row updates only that field (one change row); a record changed
// in the engine is a conflict and keeps its engine value; the old rows are only read. Deletes, at the end, everything it
// made: the old rows, the engine records with their change rows, and the links. Needs seed-virtual-erp-org.mjs and an
// APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F8. Where the old lead table does not exist, the check makes
// it as the old schema has it and drops it at the end (owner decision pending, 2026-12-02). The password is never printed.
//
// Windows PowerShell (as run-f8-check.mjs):  node scripts/meta-db/run-f9-check.mjs
// Result: .guard/real-db/f9-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, finish, must, openCheck, same, stepper } from './check-common.mjs';

const OLD_INSERT = `INSERT INTO dbo.[crm_lead] ([company_id], [owner_user_id], [status], [lead_source], [hospital_name], [phone], [sido], [open_date],
  [keyman_name], [school], [hira_sync_exclude_yn], [deleted_yn])
OUTPUT INSERTED.[lead_id] AS lead_id, CONVERT(varchar(36), INSERTED.[public_id]) AS public_id
VALUES (@company, (SELECT [user_id] FROM dbo.[crm_user] WHERE [company_id] = @company AND [public_id] = TRY_CONVERT(uniqueidentifier, @owner)),
  @status, N'HIRA', @name, N'02-0000-0000', N'Seoul', '2019-03-04', N'Kim', N'School', 0, @deleted)`;

// The old lead table as database/migrations/002 (and 016) make it, for a database where the old app's tables were never
// created (the owner's PC, 2026-12-02). Made only when missing, and dropped again at the end by the run that made it.
const OLD_TABLE = `CREATE TABLE dbo.crm_lead(
  lead_id bigint IDENTITY(1,1) PRIMARY KEY, public_id uniqueidentifier NOT NULL DEFAULT NEWID(), company_id bigint NOT NULL,
  owner_user_id bigint NULL, status varchar(30) NOT NULL DEFAULT 'NEW', lead_source varchar(30) NOT NULL DEFAULT 'HIRA',
  hospital_name nvarchar(200) NOT NULL, phone varchar(50) NULL, address nvarchar(500) NULL, sido nvarchar(50) NULL, sigungu nvarchar(80) NULL,
  eupmyeondong nvarchar(80) NULL, latitude decimal(10,7) NULL, longitude decimal(10,7) NULL, encrypted_provider_no varchar(200) NULL,
  provider_no varchar(50) NULL, open_date date NULL, business_no varchar(20) NULL, keyman_name nvarchar(100) NULL, keyman_type varchar(30) NULL,
  keyman_mobile varchar(50) NULL, keyman_email varchar(200) NULL, school nvarchar(100) NULL, cohort nvarchar(50) NULL, major nvarchar(100) NULL,
  main_system nvarchar(100) NULL, sub_system nvarchar(100) NULL, contact_exclude_reason nvarchar(500) NULL, hira_sync_exclude_yn bit NOT NULL DEFAULT 0,
  converted_at datetime2(0) NULL, converted_by bigint NULL, deleted_yn bit NOT NULL DEFAULT 0,
  created_at datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(), created_by bigint NULL, updated_at datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_by bigint NULL, row_version rowversion, hira_source_version bigint NOT NULL DEFAULT 0, hira_source_hash char(64) NULL)`;

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, oldIds = [], created = [];
  let links = [], madeTable = false;
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: 'f9-real-db-check', note: 'F9 check: repository metadata' });
    const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
    const { runMigration } = dist('database/crm-migration.js');
    const published = new PublishedModels(sqlPublishedPorts(ctx.db));
    const rep = who(people.rep, 'SALES_REP');
    let n = 0;
    const run = apply => runMigration(ctx.db, () => published.current(), { objectKey: 'lead', companyId: COMPANY, apply, runId: `f9-check-${started}-${n += 1}` });
    const q = (text, params = {}) => ctx.db.transaction(query => query(text, { company: COMPANY, ...params }));
    const oldRows = async () => (await q('SELECT [lead_id], [status], [hospital_name], [phone], [deleted_yn] FROM dbo.[crm_lead] WHERE [company_id] = @company ORDER BY [lead_id]')).recordset;
    // Key order does not matter: every compared object is put in key order first.
    const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    const counts = r => sorted(Object.fromEntries(Object.entries(r.counts).filter(([, v]) => v)));

    await step('the old lead table: kept when it exists, otherwise made as the old schema has it (dropped at the end)', async () => {
      const exists = (await q("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = N'crm_lead'")).recordset.length > 0;
      if (!exists) { await q(OLD_TABLE); madeTable = true; }
      return { made: madeTable };
    });
    await step('company -1 has no old leads yet (the check moves every old lead of the company)', async () => {
      same((await oldRows()).length, 0, 'old leads of company -1');
    });
    const before = await step('put five synthetic old leads into dbo.crm_lead of company -1', async () => {
      const put = async (status, name, owner, deleted = 0) => {
        const [r] = (await q(OLD_INSERT, { status, name, owner, deleted })).recordset;
        oldIds.push(Number(r.lead_id));
        return String(r.public_id).toUpperCase();
      };
      const mine = await put('KEYMAN_MEETING', `F9 check ${started} A`, people.rep);
      await put('CONVERTED', `F9 check ${started} B`, null);
      await put('LOST', `F9 check ${started} C`, people.rep);
      await put('NEW', `F9 check ${started} D`, people.rep, 1);
      await put('NEW', ' ', people.rep);
      return { mine, rows: await oldRows() };
    });
    await step('dry run: 2 new, 2 refused (unknown state, no hospital name), 1 deleted; nothing is written', async () => {
      const r = await run(false);
      same(counts(r), sorted({ NEW: 2, DELETED: 1, REFUSED: 2 }), 'counts');
      same(sorted(r.refusals), sorted({ 'UNKNOWN_CODE status': 1, 'REQUIRED hospital_name': 1 }), 'refusals');
      // B has no owner at all (NULL), which is not an unknown owner: only its converted note.
      same(sorted(r.notes), sorted({ CONVERTED_LINK_DROPPED: 1 }), 'notes');
      same((await q("SELECT COUNT(*) AS n FROM dbo.[crm_obj_lead] WHERE [company_id] = @company AND [created_by] LIKE N'migration:%'")).recordset[0].n, 0, 'records');
    });
    const moved = await step('run: two engine records with links; the salesperson reads theirs with the moved values', async () => {
      const r = await run(true);
      same(counts(r), sorted({ NEW: 2, DELETED: 1, REFUSED: 2 }), 'counts');
      links = (await q('SELECT [source_id], [record_id] FROM dbo.[crm_migration_link] WHERE [company_id] = @company ORDER BY [record_id]')).recordset
        .map(l => ({ source: String(l.source_id), id: Number(l.record_id) }));
      for (const l of links) created.push(['lead', l.id]);
      same(links.length, 2, 'links');
      const id = links.find(l => l.source === before.mine)?.id;
      must(id, 'link of the salesperson\'s lead');
      const v = (await api.get(rep, 'lead', String(id))).values;
      same([v.hospital_name, v.status, v.owner_name?.toUpperCase(), v.keyman_surname, v.keyman_school, v.lead_source, v.open_date, v.hira_sync_exclude_yn],
        [`F9 check ${started} A`, 'KEYMAN_MEETING', people.rep.toUpperCase(), 'Kim', 'School', 'HIRA', '2019-03-04', false], 'values');
      return { id, lead: oldIds[0] };
    });
    await step('a second run finds both the same', async () => same(counts(await run(true)), sorted({ SAME: 2, DELETED: 1, REFUSED: 2 }), 'counts'));
    await step('a changed old row updates only that field, with one change row', async () => {
      const changes = async () => (await q("SELECT COUNT(*) AS n FROM dbo.[crm_record_change] WHERE [company_id] = @company AND [record_id] = @id AND [changed_by] LIKE N'migration:%'", { id: moved.id })).recordset[0].n;
      const had = await changes();
      await q("UPDATE dbo.[crm_lead] SET [phone] = N'031-000-0000' WHERE [lead_id] = @id", { id: moved.lead });
      same(counts(await run(true)), sorted({ UPDATE: 1, SAME: 1, DELETED: 1, REFUSED: 2 }), 'counts');
      same((await api.get(rep, 'lead', String(moved.id))).values.phone, '031-000-0000', 'phone');
      same(await changes(), had + 1, 'change rows');
    });
    await step('a record changed in the engine is a conflict: the engine value stays', async () => {
      await api.update(rep, 'lead', String(moved.id), { phone: '032-000-0000' });
      await q("UPDATE dbo.[crm_lead] SET [phone] = N'033-000-0000' WHERE [lead_id] = @id", { id: moved.lead });
      same(counts(await run(true)), sorted({ CONFLICT_EDITED: 1, SAME: 1, DELETED: 1, REFUSED: 2 }), 'counts');
      same((await api.get(rep, 'lead', String(moved.id))).values.phone, '032-000-0000', 'phone');
    });
    await step('the old rows were only read (except the two phone changes this check made)', async () => {
      const now = await oldRows();
      same(now.map(r => [r.lead_id, r.status, r.hospital_name, r.deleted_yn]), before.rows.map(r => [r.lead_id, r.status, r.hospital_name, r.deleted_yn]), 'old rows');
    });
  } catch { /* recorded in steps */ } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.db && (oldIds.length || links.length)) {
      await step('delete the links and the old rows this check made', async () => {
        const ids = oldIds.join(','), sources = links.map((_, i) => `@s${i}`).join(',');
        const params = Object.fromEntries(links.map((l, i) => [`s${i}`, l.source]));
        let removed = 0;
        await ctx.db.transaction(async query => {
          if (links.length) removed += (await query(`DELETE FROM dbo.[crm_migration_link] WHERE [company_id] = @company AND [source_id] IN (${sources})`, { company: COMPANY, ...params })).rowsAffected?.[0] ?? 0;
          if (oldIds.length && !madeTable) removed += (await query(`DELETE FROM dbo.[crm_lead] WHERE [company_id] = @company AND [lead_id] IN (${ids})`, { company: COMPANY })).rowsAffected?.[0] ?? 0;
        });
        return { removed };
      }).catch(() => undefined);
    }
    if (ctx.db && madeTable) {
      await step('drop the old lead table this run made', async () => {
        await ctx.db.transaction(query => query("IF OBJECT_ID(N'dbo.crm_lead', N'U') IS NOT NULL DROP TABLE dbo.crm_lead"));
      }).catch(() => undefined);
    }
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f9-check', 'F9 lead migration on company -1', { steps, started, cfg: ctx.cfg, reached: 'the old rows were only read' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
