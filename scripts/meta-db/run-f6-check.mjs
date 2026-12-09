#!/usr/bin/env node
// F6 real-database check (owner's PC): the screen editor's server side on the real metadata version store. Reads the lead
// detail screen as an admin, refuses a non-admin and a read-only change, stages a placement change (a field moved, a field
// hidden, a new section titled in both languages), returns the changed files, refuses to publish it once another version
// was published (STALE_BASE, base_id kept in crm_meta_version), stages it again on the new base, publishes it, sees the new
// placement in the published UI model, rolls back and sees the repository's placement again.
// It works only on crm_meta_* tables: no record, no org chart. The published settings end as the repository's (the
// rollback returns to the version this run published first, which has the repository's files). Version rows stay (history).
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f6-check.mjs
// Result: .guard/real-db/f6-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectAndPublish, contracts, finish, must, same, stepper } from './check-common.mjs';

const ADMIN = { userId: 'f6-real-db-check', permissions: ['config.edit', 'config.publish.scope'] };
// F10 split a large screen into chunk files (screens/detail/01.json …); the screen is the chunks joined in order.
const IS_DETAIL = /^metadata\/objects\/lead\/screens\/detail(\.json|\/[0-9]+\.json)$/;
const detailOf = files => contracts.joinScreenChunks(files.filter(f => IS_DETAIL.test(f.path)).sort((a, b) => a.path.localeCompare(b.path)).map(f => JSON.parse(f.content)));
const SECTION = 'f6_check';
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps };
  try {
    const { engine, meta, db } = await connectAndPublish(step, secrets, ctx, { actor: ADMIN.userId, note: 'F6 check: repository metadata' });
    const versions = new engine.MetadataVersions(new meta.SqlMetaVersionStore(db));
    const screens = new engine.ScreenAdmin(versions), admin = new engine.AdminVersions(versions);
    const refused = async (work, code) => { try { await work(); } catch (e) { if (e.code === code) return e; throw e; } throw new Error(`expected ${code}, but it was accepted`); };
    const field = (entry, key) => entry.fields.fields.find(f => f.key === key);
    const repoDetail = await step('the published lead detail screen (its chunk files joined)', async () => detailOf((await versions.published()).files));
    delete steps[steps.length - 1].detail;
    await step('crm_meta_version has the base_id column', async () => {
      const r = await db.transaction(q => q("SELECT (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'crm_meta_version' AND column_name = 'base_id') AS n", {}));
      must(r.recordset[0].n !== null, 'base_id is missing');
    });
    const model = await step('an admin reads the lead detail screen with its base version', async () => {
      const m = await screens.read('lead', 'detail', ADMIN, 'ko-KR');
      same(canon(m.entry), canon(repoDetail), 'the published screen');
      return { base: m.publishedVersionId, entry: m.entry, screens: m.screens };
    });
    const base = model.base;
    steps[steps.length - 1].detail = { base, screens: model.screens };
    await step('a non-admin may not read it (FORBIDDEN)', () => refused(() => screens.read('lead', 'detail', { userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN').then(() => undefined));
    await step('a read-only change is refused with its reason, nothing staged', async () => {
      const s = structuredClone(model.entry);
      field(s, 'updated_at').readOnly = false;
      const e = await refused(() => screens.stage('lead', 'detail', { screen: s, baseVersionId: base }, ADMIN), 'SCREEN_EDIT_NOT_ALLOWED');
      same(e.refusals, [{ path: 'fields/fields[updated_at]', reason: 'FIELD_LOCKED' }], 'refusals');
      same((await versions.published()).id, base, 'published');
    });
    const edited = structuredClone(model.entry);
    Object.assign(field(edited, 'phone'), { sectionId: 'region', order: 0 });
    field(edited, 'business_no').visible = false;
    edited.screen.sections.push({ id: SECTION, tabId: 'basic', titleKey: `lead.section.${SECTION}`, order: 9, columns: 1 });
    Object.assign(field(edited, 'sigungu'), { sectionId: SECTION, order: 0 });
    const labels = [{ key: `lead.section.${SECTION}`, 'ko-KR': 'F6 check (ko)', 'en-US': 'F6 check' }];
    const first = await step('stage a placement change with a new section; the version keeps its base', async () => {
      const id = await screens.stage('lead', 'detail', { screen: edited, newLabels: labels, baseVersionId: base, note: 'F6 check' }, ADMIN);
      same((await versions.version(id)).baseId, base, 'base_id');
      return { id };
    });
    await step('the changed files are the screen and the two term files', async () => {
      same([...new Set((await screens.changedFiles('lead', 'detail', first.id, ADMIN)).map(f => (IS_DETAIL.test(f.path) ? 'detail' : f.path)))], ['detail', 'metadata/terms/ko-KR/lead.json', 'metadata/terms/en-US/lead.json'], 'files');
    });
    const between = await step('another version is published meanwhile (the repository files again)', async () => {
      const id = await versions.stage((await versions.published()).files, ADMIN.userId, 'F6 check: publish in between');
      return { id: (await admin.publish(id, ADMIN)).id };
    });
    await step('publishing the editor version now is refused (STALE_BASE); it stays staged', async () => {
      await refused(() => admin.publish(first.id, ADMIN), 'STALE_BASE');
      same((await versions.version(first.id)).status, 'staging', 'status');
      await admin.discard(first.id, ADMIN);
    });
    await step('staging on the old base is refused too (STALE_BASE)', () => refused(() => screens.stage('lead', 'detail', { screen: edited, newLabels: labels, baseVersionId: base }, ADMIN), 'STALE_BASE').then(() => undefined));
    const second = await step('stage on the new base and publish', async () => {
      const id = await screens.stage('lead', 'detail', { screen: edited, newLabels: labels, baseVersionId: between.id, note: 'F6 check' }, ADMIN);
      return { id: (await admin.publish(id, ADMIN)).id };
    });
    await step('the published UI model has the new placement and the new title in both languages', async () => {
      for (const [locale, title] of [['ko-KR', 'F6 check (ko)'], ['en-US', 'F6 check']]) {
        const ui = (await screens.read('lead', 'detail', ADMIN, locale)).ui.screens.find(s => s.key === 'detail');
        same([ui.fields.find(f => f.key === 'phone').sectionId, ui.fields.find(f => f.key === 'business_no').visible, ui.fields.find(f => f.key === 'sigungu').sectionId, ui.sections.find(s => s.id === SECTION)?.title],
          ['region', false, SECTION, title], `placement (${locale})`);
      }
      return { published: second.id };
    });
    await step('roll back: the repository placement is published again', async () => {
      const v = await admin.rollback(ADMIN);
      same(v.id, between.id, 'restored');
      same(canon(detailOf((await versions.published()).files)), canon(repoDetail), 'detail screen');
      return { published: v.id };
    });
  } catch { /* recorded in steps */ } finally {
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f6-check', 'F6 screen editor on the metadata version store', { steps, started, cfg: ctx.cfg, reached: 'roll back: the repository' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
