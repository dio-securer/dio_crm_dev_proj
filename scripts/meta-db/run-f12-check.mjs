#!/usr/bin/env node
// F12 real-database check (owner's PC, F12 design §8; dio decision 2026-12-04 00:12Z "모두 만들기"): the menu and dictionary
// on the real metadata version store. The repository metadata is published (if it is not already); then the menu editor
// stages "contacts only in company -1" with a new English name, and it is published. Checked on the real database:
//  - the lookup tables crm_meta_menu and crm_meta_term show the new version (company list and the new name);
//  - the menu of company -1 has contacts under the new English name and the old Korean one (the language is a key);
//  - company -2 gets no contacts in its menu, and the record routes refuse it there (403 OBJECT_ACCESS_DENIED), while
//    company -1 still lists them;
//  - "see as this role" shows two roles of the published profiles (SALES_REP, BRANCH_MANAGER) with contacts off in -2;
//  - a one-step rollback puts the version before back, the lookup tables follow, and company -2 lists contacts again.
// Nothing of a company is written: company -2 is only a company number given to the engine (no row is made here; the
// second sign-in account and its company row for the browser are seed-screen-check-user.mjs's work). Version rows stay
// (history). Needs seed-virtual-erp-org.mjs and an APPROVED org chart snapshot, like F3-F11.
//
// Windows PowerShell (as run-f11-check.mjs):  pnpm build; node scripts/meta-db/run-f12-check.mjs
// Result: .guard/real-db/f12-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f12-real-db-check';
const ADMIN = { userId: ACTOR, permissions: ['config.edit', 'config.publish.scope'] };
const OTHER = COMPANY - 1;
const ROLES = ['SALES_REP', 'BRANCH_MANAGER'];
const NODE = 'contact', NAME_KEY = 'menu.contact';
const leaves = menu => (menu?.tree ?? []).flatMap(function walk(i) { return [i, ...i.children.flatMap(walk)]; });
const item = (menu, id) => leaves(menu).find(i => i.id === id);

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps };
  const undo = {};
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F12 check: repository metadata' });
    const { SqlMetaVersionStore } = dist('database/crm-meta-version-store.js');
    const { myMenu } = dist('modules/engine-api/engine-menu.js');
    const versions = new engine.MetadataVersions(new SqlMetaVersionStore(ctx.db));
    const menus = new engine.MenuAdmin(versions);
    const rep = who(people.rep, 'SALES_REP');
    const away = { ...rep, companyId: OTHER };
    const lookup = async () => {
      const [m] = (await ctx.db.transaction(q => q('SELECT version_id, company_ids FROM crm_meta_menu WHERE menu_id = @id', { id: NODE }))).recordset;
      const t = (await ctx.db.transaction(q => q('SELECT locale, term_text, version_id FROM crm_meta_term WHERE term_key = @key ORDER BY locale', { key: NAME_KEY }))).recordset;
      return { menu: m, terms: Object.fromEntries(t.map(r => [r.locale, r.term_text])), termVersions: [...new Set(t.map(r => r.version_id))] };
    };

    const base = await step('the published version has a menu; contacts are open to every company; the lookup tables match it', async () => {
      const v = await versions.published();
      const l = await lookup();
      must(l.menu, `no ${NODE} row in crm_meta_menu`);
      same([Number(l.menu.version_id), l.menu.company_ids], [v.id, null], 'menu row');
      same(l.termVersions.map(Number), [v.id], 'term rows');
      return { id: v.id, names: l.terms };
    });
    undo.versions = versions; undo.base = base.id;
    const english = `${base.names['en-US']} (F12 check)`;
    const staged = await step('the menu editor stages: contacts only for company -1, with a new English name', async () => {
      const labels = { ...base.names, 'en-US': english };
      return (await menus.stage({ baseVersionId: base.id, note: 'F12 check: contacts only in company -1', changes: [{ op: 'set', id: NODE, labels, companyIds: [COMPANY] }] }, ADMIN)).id;
    });
    await step('it is published (a narrowing: no widening to acknowledge); the lookup tables follow in the same transaction', async () => {
      undo.staged = staged;
      same((await versions.publish(staged, ACTOR)).id, staged, 'published');
      const l = await lookup();
      same([Number(l.menu.version_id), l.menu.company_ids, l.terms['en-US'], l.termVersions.map(Number)], [staged, String(COMPANY), english, [staged]], 'lookup rows');
      return { version: staged };
    });
    await step('company -1: contacts in the menu under the new English name; the Korean name is unchanged', async () => {
      same(item((await myMenu(api, rep, 'en-US')).menu, NODE)?.label, english, 'en-US');
      same(item((await myMenu(api, rep, 'ko-KR')).menu, NODE)?.label, base.names['ko-KR'], 'ko-KR');
      return { items: leaves((await myMenu(api, rep, 'en-US')).menu).length };
    });
    await step('company -2: no contacts in the menu, and the record routes refuse contacts there; company -1 still lists them', async () => {
      same(item((await myMenu(api, away, 'en-US')).menu, NODE), undefined, 'menu of company -2');
      const refused = await expectCode(() => api.list(away, NODE, {}), 403, 'OBJECT_ACCESS_DENIED');
      await api.list(rep, NODE, {});
      return refused;
    });
    await step(`see as this role (${ROLES.join(', ')}): contacts are off in company -2 for both, on in company -1`, async () => {
      const out = {};
      for (const role of ROLES) for (const companyId of [COMPANY, OTHER]) {
        const p = await menus.preview({ role, companyId, locale: 'en-US' }, ADMIN);
        const row = p.objects.find(o => o.object === NODE);
        same(row.companyOff, companyId === OTHER, `${role} ${companyId}`);
        out[`${role} ${companyId}`] = { read: row.read, menu: leaves(p.menu).length };
      }
      return out;
    });
    await step('a one-step rollback puts the version before back; the lookup tables and company -2 follow', async () => {
      same((await versions.rollback(ACTOR)).id, base.id, 'rolled back');
      delete undo.staged;
      const l = await lookup();
      same([Number(l.menu.version_id), l.menu.company_ids, l.terms, l.termVersions.map(Number)], [base.id, null, base.names, [base.id]], 'lookup rows');
      must(item((await myMenu(api, away, 'en-US')).menu, NODE), 'contacts are back in the menu of company -2');
      await api.list(away, NODE, {});
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (undo.staged && (await undo.versions.published().catch(() => undefined))?.id === undo.staged)
      await step('roll back the menu change (the run stopped early)', () => undo.versions.rollback(ACTOR)).catch(() => undefined);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f12-check', 'F12 menu by company, dictionary names, lookup tables, role preview and rollback on company -1/-2', { steps, started, cfg: ctx.cfg, reached: 'a one-step rollback' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
