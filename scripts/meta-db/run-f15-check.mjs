#!/usr/bin/env node
// F15 real-database check (owner's PC): exchanges and returns with comments on the real PostgreSQL and the record tables of
// the synthetic company -1. The repository metadata is published (if it is not already). A sales rep of the head office
// (company code 01) records a return for an account, adds two item lines (the count follows), starts and completes it.
// A salesperson outside the branch sees it read-only (marked, no edit, no lines, no actions) and comments on it; the rep
// reads that comment; as the owner with the delete grant it may hide it, the outsider may hide only their own. The ERP return number is a field of company 01 only. Deletes, at the end, the
// records it created with their comments and change rows. No row content is printed.
// Connection settings come from environment variables only; the password is never printed. Needs
// seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F16.
//
// Windows PowerShell (as run-f16-check.mjs):  pnpm build; node scripts/meta-db/run-f15-check.mjs
// Result: .guard/real-db/f15-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f15-real-db-check';
const HQ = '01', ABROAD = 'F15CHECK';

async function main() {
  const started = new Date().toISOString();
  const today = started.slice(0, 10);
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [], commented = [];
  const add = (object, id) => { created.push([object, id]); return id; };
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F15 check: repository metadata' });
    const { EngineComments } = dist('modules/engine-api/engine-comments.js');
    const comments = new EngineComments(api, ctx.db);
    const as = (user, role, code) => ({ ...who(user, role), companyCode: code });
    const rep = as(people.rep, 'SALES_REP', HQ), outsider = as(people.outsider, 'SALES_REP', HQ), abroad = as(people.rep, 'SALES_REP', ABROAD);

    await step('the two objects are published and open for a sales rep', async () => {
      for (const object of ['return_request', 'return_item']) must((await api.ui(rep, object, 'ko-KR')).fields.length > 0, object);
    });
    const made = await step('a sales rep records a return for an account: it starts RECEIVED', async () => {
      const acc = add('account', (await api.create(rep, 'account', { name: `F15 check ${started}` })).id);
      const r = await api.create(rep, 'return_request', { name: `F15 return ${started}`, account: acc, kind: 'RETURN', received_on: today, reason: 'DEFECT' });
      add('return_request', r.id);
      same([r.values.status, r.values.owner_name], ['RECEIVED', people.rep], 'record');
      return { acc, id: r.id };
    });
    await step('two item lines are saved together and the count follows', async () => {
      const rows = [{ values: { item_name: 'Item A', quantity: 2 } }, { values: { item_name: 'Item B', quantity: 1 } }];
      same(await api.lines(rep, 'return_request', made.id, 'return_item', { rows, removed: [] }), { object: 'return_item', parent: made.id, created: 2, updated: 0, removed: 0 }, 'lines');
      (await api.list(rep, 'return_item', { 'ref.return_request': made.id })).items.forEach(r => add('return_item', r.id));
      same(Number((await api.get(rep, 'return_request', made.id)).values.item_count), 2, 'count');
      same((await api.list(rep, 'return_request', { 'ref.account': made.acc })).items.map(r => r.id), [made.id], 'related list');
    });
    await step('a salesperson outside the branch reads it read-only: no edit, no lines, no actions', async () => {
      same((await api.get(outsider, 'return_request', made.id)).readOnly, true, 'readOnly');
      same((await api.get(rep, 'return_request', made.id)).readOnly, undefined, 'owner');
      await expectCode(() => api.update(outsider, 'return_request', made.id, { result: 'x' }), 404, 'RECORD_NOT_FOUND');
      await expectCode(() => api.lines(outsider, 'return_request', made.id, 'return_item', { rows: [{ values: { item_name: 'X', quantity: 1 } }], removed: [] }), 404);
      same((await api.available(outsider, 'return_request', made.id)).actions, [], 'actions');
    });
    await step('the outsider comments; the rep (owner, delete grant) may hide any, the outsider only their own', async () => {
      const c = await comments.add(outsider, 'return_request', made.id, { body: 'F15 check comment' });
      commented.push(made.id);
      const mine = await comments.add(rep, 'return_request', made.id, { body: 'F15 check answer' });
      const seen = (await comments.list(rep, 'return_request', made.id)).items;
      same(seen.map(x => [x.createdBy, x.canDelete]), [[people.outsider, true], [people.rep, true]], 'comments');
      same((await comments.list(outsider, 'return_request', made.id)).items.map(x => x.canDelete), [true, false], 'outsider view');
      await expectCode(() => comments.remove(outsider, 'return_request', made.id, mine.id), 403, 'OBJECT_ACCESS_DENIED');
      same(await comments.remove(outsider, 'return_request', made.id, c.id), { id: c.id, deleted: true }, 'hide own');
      same((await comments.list(rep, 'return_request', made.id)).items.length, 1, 'after hide');
    });
    await step('the flow: start, write the result, complete (DONE)', async () => {
      await api.action(rep, 'return_request', made.id, 'start', {});
      await api.update(rep, 'return_request', made.id, { result: 'replaced' });
      await api.action(rep, 'return_request', made.id, 'complete', {});
      same((await api.get(rep, 'return_request', made.id)).values.status, 'DONE', 'status');
    });
    await step('the ERP return number is on the screens of company 01 only', async () => {
      const keys = async actor => (await api.ui(actor, 'return_request', 'ko-KR')).fields.map(f => f.key);
      same([(await keys(rep)).includes('erp_ref'), (await keys(abroad)).includes('erp_ref')], [true, false], 'erp_ref');
    });
    await step('the comment table exists with its index', async () => {
      const r = await ctx.db.transaction(q => q(`SELECT to_regclass('crm_record_comment') IS NOT NULL AS t, to_regclass('ix_crm_record_comment_record') IS NOT NULL AS i`, {}));
      same([r.recordset[0].t, r.recordset[0].i], [true, true], 'table');
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && commented.length) {
      await step('delete the comments of the records this run made', async () => ctx.db.transaction(async q => {
        const live = (await q("SELECT physical FROM crm_meta_obj_name WHERE scope = '' AND retired IS NULL AND name_key = 'return_request'", {})).recordset[0]?.physical;
        must(typeof live === 'string', 'no live table for return_request');
        const r = await q('DELETE FROM crm_record_comment WHERE company_id = @company AND record_table = @table AND record_id = ANY(CAST(@ids AS bigint[]))',
          { company: COMPANY, table: live, ids: `{${commented.join(',')}}` });
        return { comments: r.rowsAffected?.reduce((a, b) => a + b, 0) ?? 0 };
      })).catch(() => undefined);
    }
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created.reverse());
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f15-check', 'F15 exchanges and returns with comments on company -1', { steps, started, cfg: ctx.cfg, reached: 'the comment table exists with its index' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
