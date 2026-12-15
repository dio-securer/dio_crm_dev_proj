#!/usr/bin/env node
// F17 real-database check (owner's PC): sales targets and the home screen's targets and results through the engine API on
// the real PostgreSQL and the record tables of the synthetic company -1. The repository metadata is published (if it is
// not already). A CRM admin (target manager) sets a company target for a far-future month (2099-12, so no real sale or
// order falls in it) and allocates it to the rep's branch, the unit above and the rep in one save; the allocation rows take
// the parent's period, the company target shows what is allocated and what is not, and a second company target of the same
// month is refused (409 DUPLICATE_RECORD). A sales rep reads the target read-only and cannot write one (403).
// Results: as the head office (code 01, setting erp_sales) made-up ERP sales rows (SDD100_CRM) of a made-up customer code
// are counted for the rep who owns that account now, summed up the units, and for the company; as another company code
// (setting default order_amount) order totals by order date and owner are counted. Deletes, at the end, the records and
// the ERP rows it made. No row content is printed.
// F17 PR 2: visit statistics per owner as the rep, the branch head and a rep outside the branch read them (VISIT with an
// OUT time only), idle accounts (a new account without a visit, then visited today), and an account's monthly visits.
// Connection settings come from environment variables only; the password is never printed. Needs
// seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F16.
//
// Windows PowerShell (as run-f16-check.mjs):  pnpm build; node scripts/meta-db/run-f17-check.mjs
// Result: .guard/real-db/f17-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f17-real-db-check';
const HQ = '01', ABROAD = 'F17CHECK';
const MONTH = { period_type: 'MONTH', period_start: '2099-12-01' };
const DAYS = { day: '2099-12-15', today: '2099-12-10' };

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  const add = (object, id) => { created.push([object, id]); return id; };
  const cust = `F17CHK${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  let erpWritten = false;
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F17 check: repository metadata' });
    const { EngineTargets } = dist('modules/engine-api/engine-targets.js');
    const { EngineVisits } = dist('modules/engine-api/engine-visits.js');
    const { ErpRowStore } = dist('database/crm-erp-rows.js');
    const { recordTx } = dist('database/crm-obj-store.js');
    const targets = new EngineTargets(api, ctx.db), visits = new EngineVisits(api, ctx.db);
    const as = (user, role, code) => ({ ...who(user, role), companyCode: code });
    const admin = as(people.upper, 'CRM_ADMIN', HQ), rep = as(people.rep, 'SALES_REP', HQ), repAbroad = as(people.rep, 'SALES_REP', ABROAD);
    const head = as(people.head, 'BRANCH_MANAGER', HQ), outsider = as(people.outsider, 'SALES_REP', HQ);
    const seed = async (object, values) => {
      const { shape } = await api.shapeOf(object), scope = { companyId: COMPANY, actor: ACTOR };
      return ctx.db.transaction(async q => add(object, String((await recordTx(q, new Date()).insert(shape, scope, values)).id)));
    };

    const top = await step('a CRM admin sets a company target for 2099-12 and allocates it in one save (branch, unit above, rep)', async () => {
      const id = add('sales_target', (await api.create(admin, 'sales_target', { name: `F17 check ${started}`, ...MONTH, level: 'COMPANY', amount: 1000 })).id);
      const r = await api.lines(admin, 'sales_target', id, 'sales_target', { rows: [
        { values: { name: 'F17 branch', level: 'UNIT', unit_id: people.unit, amount: 500 } },
        { values: { name: 'F17 upper', level: 'UNIT', unit_id: people.upperUnit, amount: 300 } },
        { values: { name: 'F17 rep', level: 'USER', user_id: people.rep, amount: 200 } }], removed: [] });
      same(r.created, 3, 'lines');
      const rows = (await api.list(admin, 'sales_target', { 'ref.parent': id })).items;
      rows.forEach(x => add('sales_target', x.id));
      same(rows.map(x => [x.values.period_type, x.values.period_start]), [['MONTH', '2099-12-01'], ['MONTH', '2099-12-01'], ['MONTH', '2099-12-01']], 'period');
      const t = (await api.get(admin, 'sales_target', id)).values;
      same([Number(t.allocated), Number(t.unallocated)], [1000, 0], 'allocation');
      return id;
    });
    await step('a second company target of the same month is refused (409 DUPLICATE_RECORD)', () =>
      expectCode(() => api.create(admin, 'sales_target', { name: 'F17 again', ...MONTH, level: 'COMPANY', amount: 1 }), 409, 'DUPLICATE_RECORD'));
    await step('a sales rep reads the target read-only and cannot write one (403)', async () => {
      same((await api.get(rep, 'sales_target', top)).readOnly, true, 'read-only');
      await expectCode(() => api.create(rep, 'sales_target', { name: 'F17 rep', period_type: 'MONTH', period_start: '2099-11-01', level: 'COMPANY', amount: 1 }), 403);
      await expectCode(() => api.update(rep, 'sales_target', top, { amount: 1 }), 403);
    });
    await step('01: ERP sales of the account the rep owns count for the rep, the units above and the company', async () => {
      ctx.account = await seed('account', { name: `F17 account ${started}`, erp_code: cust, owner_name: people.rep });
      const sale = (no, c, day, amt) => ({ key: JSON.stringify([HQ, `${cust}${no}`]), stamp: null, flag: null,
        data: { co_cd: HQ, cust_cd: c, sal_no: `${cust}${no}`, sal_dt: `${day} 00:00:00`, sal_amt: amt, tot_amt: '999999' } });
      erpWritten = true;
      await ctx.db.transaction(q => new ErpRowStore().upsert(q, 'SDD100_CRM', [sale('1', cust, '2099-12-03', '150'), sale('2', cust, '2099-12-31', '50.5'),
        sale('3', `${cust}X`, '2099-12-10', '30'), sale('4', cust, '2099-11-30', '7000')]));
      const view = await targets.summary(admin, DAYS);
      same([view.basis, view.period.from, view.period.to, view.period.daysLeft, view.company.target, view.company.actual], ['erp_sales', '2099-12-01', '2099-12-31', 22, 1000, 230.5], 'company');
      must(typeof view.asOf === 'string', 'asOf');
      const unit = id => view.units.find(u => u.unitId === id);
      same([unit(people.unit)?.target, unit(people.unit)?.actual, unit(people.upperUnit)?.target, unit(people.upperUnit)?.actual], [500, 200.5, 300, 200.5], 'units');
      const mine = await targets.summary(rep, DAYS);
      same([mine.me.userId, mine.me.target, mine.me.actual, mine.me.rate], [people.rep, 200, 200.5, 100.3], 'me');
      must(!mine.units.some(u => u.unitId === people.upperUnit), 'a rep sees only their own unit');
      must((await targets.summary(head, DAYS)).units.some(u => u.unitId === people.unit), 'the branch head sees the branch');
      return { units: view.units.length };
    });
    await step('another company code: order totals by order date and owner are the result (order_amount)', async () => {
      await seed('order', { name: `F17 order A ${started}`, order_date: '2099-12-02', owner_name: people.rep, item_total: 120 });
      await seed('order', { name: `F17 order B ${started}`, order_date: '2100-01-02', owner_name: people.rep, item_total: 999 });
      const view = await targets.summary(repAbroad, DAYS);
      same([view.basis, view.asOf, view.me.actual, view.company.actual], ['order_amount', null, 120, 120], 'orders');
      await expectCode(() => targets.summary(repAbroad, { type: 'YEAR' }), 400, 'BAD_PERIOD');
    });
    await step('visits: VISIT activities with an OUT time count per owner, as the rep and the branch head read them', async () => {
      const act = (day, type, out, stay) => seed('activity', { subject: `F17 ${type} ${day} ${started}`, activity_type: type, activity_date: day, owner_name: people.rep,
        account: ctx.account, ...(out ? { out_at: `${day}T05:00:00.000Z` } : {}), ...(stay !== undefined ? { stay_minutes: stay } : {}) });
      await act('2099-12-03', 'VISIT', true, 30); await act('2099-12-20', 'VISIT', true, 50); await act('2099-12-10', 'VISIT', false); await act('2099-12-11', 'CALL', true);
      const period = { from: '2099-12-01', to: '2099-12-31' };
      const mine = await visits.stats(rep, period);
      same([mine.rule.types, mine.rule.requiresOut, mine.rows.map(r => [r.owner, r.visits, r.accounts, r.avgStay, r.lastVisit])],
        [['VISIT'], true, [[people.rep, 2, 1, 40, '2099-12-20']]], 'rep');
      must((await visits.stats(head, period)).rows.some(r => r.owner === people.rep && r.visits === 2), 'the branch head sees the rep');
      must(!(await visits.stats(outsider, period)).rows.some(r => r.owner === people.rep), 'a rep outside the branch does not');
    });
    await step('idle accounts: a new account of the rep without a visit is idle until it is visited today', async () => {
      const count = async () => (await visits.idle(rep, { mine: 'true', limit: '0' })).total;
      const before = await count();
      const id = await seed('account', { name: `F17 idle ${started}`, owner_name: people.rep });
      same(await count(), before + 1, 'after the account');
      const today = new Date().toISOString().slice(0, 10);
      await seed('activity', { subject: `F17 today ${started}`, activity_type: 'VISIT', activity_date: today, owner_name: people.rep, account: id, out_at: new Date().toISOString() });
      same(await count(), before, 'after the visit');
      const m = await visits.monthly(rep, id);
      same([m.months.length, m.months[11].month, m.months[11].visits], [12, today.slice(0, 7), 1], 'monthly');
      await expectCode(() => visits.monthly(outsider, id), 404);
      return { idleBefore: before };
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && erpWritten) {
      await step('delete the made-up ERP sales rows', async () => ctx.db.transaction(async q => {
        const r = await q(`DELETE FROM "crm_erp_row" WHERE "interface_key" = 'SDD100_CRM' AND data->>'cust_cd' LIKE @cust`, { cust: `${cust}%` });
        return { rows: r.rowsAffected?.reduce((a, b) => a + b, 0) ?? 0 };
      })).catch(() => undefined);
    }
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created.reverse());
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f17-check', 'F17 sales targets and the home screen results on company -1', { steps, started, cfg: ctx.cfg, reached: 'idle accounts: a new account' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
