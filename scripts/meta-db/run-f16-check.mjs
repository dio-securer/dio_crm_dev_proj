#!/usr/bin/env node
// F16 real-database check (owner's PC): contracts, payment schedules, orders, order lines and products through the engine
// API on the real PostgreSQL and the record tables of the synthetic company -1. The repository metadata is published (if it
// is not already). A sales rep of the head office (company code 01) makes a contract from an opportunity (the opportunity
// is won and marked), asks the ERP (REQUESTED), cannot record the ERP answer (403), and the branch head records it
// (APPROVED, ERP number kept); the rep places an order on it and adds a line (amount = quantity x unit price) and a payment
// schedule. A rep of another company code does not see the ERP request, is refused it (ACTION_DISABLED), and asks the
// internal approval instead: the branch head approves and the contract is APPROVED. Deletes, at the end, the records it
// created with their approval requests, notifications and change rows. No row content is printed.
// Connection settings come from environment variables only; the password is never printed. Needs
// seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F14.
//
// Windows PowerShell (as run-f14-check.mjs):  pnpm build; node scripts/meta-db/run-f16-check.mjs
// Result: .guard/real-db/f16-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f16-real-db-check';
const HQ = '01', ABROAD = 'F16CHECK';
const PACKAGE = { package_division: 'V01', package_type: 'V01', package_detail: 'V01' };

async function main() {
  const started = new Date().toISOString();
  const today = started.slice(0, 10);
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  const add = (object, id) => { created.push([object, id]); return id; };
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F16 check: repository metadata' });
    const { decideApproval } = dist('modules/engine-api/engine-approval-decide.js');
    const as = (user, role, code) => ({ ...who(user, role), companyCode: code });
    const rep = as(people.rep, 'SALES_REP', HQ), repAbroad = as(people.rep, 'SALES_REP', ABROAD);
    const head = as(people.head, 'BRANCH_MANAGER', HQ), headAbroad = as(people.head, 'BRANCH_MANAGER', ABROAD);
    const actionsOf = async (actor, object) => new Set((await api.ui(actor, object, 'ko-KR')).actions.map(a => a.key));

    await step('the five objects are published and open for a sales rep', async () => {
      for (const object of ['contract', 'payment_schedule', 'order', 'order_item', 'product']) must((await api.ui(rep, object, 'ko-KR')).fields.length > 0, object);
    });
    await step('the contract actions follow the company code: ERP request for 01, internal approval for others', async () => {
      const hq = await actionsOf(rep, 'contract'), abroad = await actionsOf(repAbroad, 'contract');
      same([hq.has('request_erp'), hq.has('request_approval'), abroad.has('request_erp'), abroad.has('request_approval')], [true, false, false, true], 'actions');
      same([hq.has('place_order'), abroad.has('place_order')], [true, true], 'order');
    });
    const opp = await step('a sales rep makes an account and an opportunity', async () => {
      const acc = add('account', (await api.create(rep, 'account', { name: `F16 check ${started}` })).id);
      const id = add('opportunity', (await api.create(rep, 'opportunity', { name: `F16 opportunity ${started}`, account: acc, amount: 1200000 })).id);
      return { acc, id };
    });
    const contract = await step('create_contract: a DRAFT contract with the opportunity amount; the opportunity is won and marked', async () => {
      const r = await api.action(rep, 'opportunity', opp.id, 'create_contract', { contract_date: today, ...PACKAGE });
      const id = add('contract', r.created.contract);
      same([r.values.create_contract, r.values.stage], [true, 'WON'], 'opportunity');
      const c = (await api.get(rep, 'contract', id)).values;
      same([c.status, Number(c.product_amount), Number(c.goods_amount), Number(c.amount), c.account, c.opportunity],
        ['DRAFT', 1200000, 0, 1200000, opp.acc, opp.id], 'contract');
      return id;
    });
    await step('01: the rep asks the ERP (REQUESTED) and cannot record the answer (403)', async () => {
      same((await api.action(rep, 'contract', contract, 'request_erp', {})).values.status, 'REQUESTED', 'status');
      await expectCode(() => api.action(rep, 'contract', contract, 'erp_approve', { erp_contract_no: 'F16-1' }), 403);
    });
    await step('01: the branch head records the ERP approval: APPROVED with the ERP contract number', async () => {
      const r = await api.action(head, 'contract', contract, 'erp_approve', { erp_contract_no: 'F16-CHECK-1' });
      same([r.values.status, r.values.erp_contract_no], ['APPROVED', 'F16-CHECK-1'], 'contract');
    });
    const order = await step('place_order: an order of the contract and its account, origin V17', async () => {
      const r = await api.action(rep, 'contract', contract, 'place_order', { order_date: today, delivery_type: 'V01' });
      const id = add('order', r.created.order);
      const o = (await api.get(rep, 'order', id)).values;
      same([o.contract, o.account, o.origin], [contract, opp.acc, 'V17'], 'order');
      return id;
    });
    await step('an order line of a product: amount = quantity x unit price', async () => {
      const product = add('product', (await api.create(head, 'product', { name: `F16 product ${started}`, item_code: 'F16CHK', orderable: true })).id);
      const line = add('order_item', (await api.create(rep, 'order_item', { order, product, quantity: 3, unit_price: 25000 })).id);
      same(Number((await api.get(rep, 'order_item', line)).values.amount), 75000, 'amount');
    });
    await step('a payment schedule of the contract', async () => {
      const id = add('payment_schedule', (await api.create(rep, 'payment_schedule', { contract, method: 'V01', first_date: today, first_amount: 1200000 })).id);
      same((await api.get(rep, 'payment_schedule', id)).values.contract, contract, 'contract');
    });
    const abroad = await step('another company code: the ERP request is refused (ACTION_DISABLED)', async () => {
      const r = await api.action(repAbroad, 'opportunity', add('opportunity', (await api.create(repAbroad, 'opportunity', { name: `F16 abroad ${started}`, account: opp.acc, amount: 500 })).id), 'create_contract', { contract_date: today, ...PACKAGE });
      const id = add('contract', r.created.contract);
      await expectCode(() => api.action(repAbroad, 'contract', id, 'request_erp', {}), 403, 'ACTION_DISABLED');
      return id;
    });
    await step('another company code: the internal approval goes to the branch head, who approves it (APPROVED)', async () => {
      const r = await api.action(repAbroad, 'contract', abroad, 'request_approval', {});
      must(r.approval?.status === 'PENDING', `no pending approval: ${JSON.stringify(r.approval ?? null)}`);
      same((await api.get(repAbroad, 'contract', abroad)).values.status, 'DRAFT', 'before');
      await decideApproval(api, headAbroad, r.approval.requestId, 'approve', {});
      same((await api.get(repAbroad, 'contract', abroad)).values.status, 'APPROVED', 'after');
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created.reverse());
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f16-check', 'F16 contracts, orders and payment schedules on company -1', { steps, started, cfg: ctx.cfg, reached: 'another company code: the internal approval' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
