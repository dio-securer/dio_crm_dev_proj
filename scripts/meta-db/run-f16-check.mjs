#!/usr/bin/env node
// F16 real-database check (owner's PC): contracts, payment schedules, orders, order lines and products through the engine
// API on the real PostgreSQL and the record tables of the synthetic company -1. The repository metadata is published (if it
// is not already). A sales rep of the head office (company code 01) makes a contract from an opportunity (the opportunity
// is won and marked), asks the ERP (REQUESTED), cannot record the ERP answer (403), and the branch head records it
// (APPROVED, ERP number kept); the rep places an order on it and adds a line (amount = quantity x unit price) and a payment
// schedule. A rep of another company code does not see the ERP request, is refused it (ACTION_DISABLED), and asks the
// internal approval instead: the branch head approves and the contract is APPROVED. Deletes, at the end, the records it
// created with their approval requests, notifications and change rows. No row content is printed.
// F16 second part: the ERP request stays off until the payment plan (saved as lines) adds up to the contract amount; the
// order lines are saved together and the order shows their total and count; the product picker offers only products that
// can be ordered (searched by item code or model too) and a line of another product is refused (NOT_ALLOWED); the product
// fill writes synthetic ERP items into the products of company -1 (crm_erp_row is not touched).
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
const PACKAGE = { package_division: 'SD707100', package_type: 'SD700100', package_detail: 'SD702100' };
// F13-304: the ERP code fields read common codes; this check gives the engine fixed ones (crm_base_code is not touched).
const FIXED_CODES = { SD707: ['SD707100'], SD700: ['SD700100'], SD702: ['SD702100'], BC527: ['BC527310'], BC912: ['BC9121'], SD250: ['SD250100'], BC400: ['BC400KRW'] };
const codes = { codes: async (_company, mains) => new Map(mains.map(m => [m, (FIXED_CODES[m] ?? []).map((code, i) => ({ code, names: { 'ko-KR': code, 'en-US': code }, active: true, order: i }))])) };

async function main() {
  const started = new Date().toISOString();
  const today = started.slice(0, 10);
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  const add = (object, id) => { created.push([object, id]); return id; };
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F16 check: repository metadata', codes });
    const { decideApproval } = dist('modules/engine-api/engine-approval-decide.js');
    const { lookupRecords } = dist('modules/engine-api/engine-lookup.js');
    const { applyItems } = dist('database/crm-product-fill.js');
    const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
    const childIds = async (actor, object, via, id) => (await api.list(actor, object, { [`ref.${via}`]: id })).items.map(r => r.id);
    const plan = (amount, date) => ({ values: { method: 'BC527310', first_date: date, first_amount: amount } });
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
    await step('the ERP request is off while the payment plan is missing or does not add up (409 RULE_ACTION_OFF)', async () => {
      await expectCode(() => api.action(rep, 'contract', contract, 'request_erp', {}), 409, 'RULE_ACTION_OFF');
      same(await api.lines(rep, 'contract', contract, 'payment_schedule', { rows: [plan(700000, today), plan(300000, today)], removed: [] }), { object: 'payment_schedule', parent: contract, created: 2, updated: 0, removed: 0 }, 'lines');
      const ids = await childIds(rep, 'payment_schedule', 'contract', contract);
      ids.forEach(id => add('payment_schedule', id));
      const c = (await api.get(rep, 'contract', contract)).values;
      same([Number(c.plan_total), Number(c.plan_diff)], [1000000, 200000], 'plan');
      await expectCode(() => api.action(rep, 'contract', contract, 'request_erp', {}), 409, 'RULE_ACTION_OFF');
      return { lines: ids.length };
    });
    await step('the payment plan lines are changed together until they add up: plan_total = amount, difference 0', async () => {
      const rows = (await api.list(rep, 'payment_schedule', { 'ref.contract': contract })).items;
      const first = rows.find(r => Number(r.values.first_amount) === 700000);
      const r = await api.lines(rep, 'contract', contract, 'payment_schedule', { rows: rows.map(x => ({ id: x.id, values: x.id === first.id ? { first_amount: 900000 } : {} })), removed: [] });
      same([r.created, r.updated], [0, 2], 'lines');
      const c = (await api.get(rep, 'contract', contract)).values;
      same([Number(c.plan_total), Number(c.plan_diff), rows.map(x => x.values.line_no).sort()], [1200000, 0, [1, 2]], 'plan');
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
      const r = await api.action(rep, 'contract', contract, 'place_order', { order_date: today, delivery_type: 'BC9121' });
      const id = add('order', r.created.order);
      const o = (await api.get(rep, 'order', id)).values;
      same([o.contract, o.account, o.origin], [contract, opp.acc, 'V17'], 'order');
      return id;
    });
    const products = await step('product fill: synthetic ERP items become products of company -1, only orderable ones', async () => {
      const current = await new PublishedModels(sqlPublishedPorts(ctx.db)).current();
      const code = `F16F${Date.now() % 1000000}`;
      const item = (suffix, more = {}) => ({ key: code + suffix, item: { flag: null, gone: false, data: { itm_cd: code + suffix, itm_nm: `F16 fill ${suffix}`, model_cd: `${code}-MODEL-${suffix}`, order_yn: 'Y', end_yn: 'N', st_qty: '5', ...more } } });
      const fill = items => ctx.db.transaction(async q => applyItems(q, current, await current.shape('product'), -1, items, new Date()));
      same(await fill([item('A'), item('B', { order_yn: 'N' }), item('C', { end_yn: 'Y' })]), { created: 1, updated: 0 }, 'first fill');
      const found = (await api.list(head, 'product', {})).items.filter(r => String(r.values.item_code).startsWith(code));
      same(found.map(r => [r.values.item_code, r.values.orderable, Number(r.values.stock), r.values.source]), [[`${code}A`, true, 5, 'ERP']], 'products');
      const a = add('product', found[0].id);
      same(await fill([item('A', { st_qty: '8' })]), { created: 0, updated: 1 }, 'second fill');
      same(Number((await api.get(head, 'product', a)).values.stock), 8, 'stock');
      const closed = add('product', (await api.create(head, 'product', { name: `F16 closed ${started}`, item_code: `${code}X`, model: `${code}-MODEL-X`, orderable: false })).id);
      return { a, closed, code, fill, item };
    });
    await step('the product picker offers only orderable products, found by item code or model', async () => {
      const pick = async q => (await lookupRecords(api, rep, 'product', { q, for: 'order_item.product' })).items.map(h => h.id);
      same([await pick(products.code), await pick(`${products.code}-MODEL`)], [[products.a], [products.a]], 'picker');
      same((await lookupRecords(api, rep, 'product', { q: products.code })).items.length, 2, 'plain lookup');
    });
    await step('order lines saved together: amount = quantity x unit price, the order shows the total and count', async () => {
      const line = (quantity, unit_price, product = products.a) => ({ values: { product, quantity, unit_price } });
      same((await api.lines(rep, 'order', order, 'order_item', { rows: [line(3, 25000), line(1, 5000)], removed: [] })).created, 2, 'lines');
      const items = (await api.list(rep, 'order_item', { 'ref.order': order })).items;
      items.forEach(r => add('order_item', r.id));
      same(items.map(r => Number(r.values.amount)).sort((x, y) => x - y), [5000, 75000], 'amounts');
      const o = (await api.get(rep, 'order', order)).values;
      same([Number(o.item_total), Number(o.item_count)], [80000, 2], 'order');
    });
    await step('a line of a product that cannot be ordered is refused (400 NOT_ALLOWED), and so is one after the ERP stops it', async () => {
      const bad = { rows: [{ values: { product: products.closed, quantity: 1, unit_price: 1 } }], removed: [] };
      try { await api.lines(rep, 'order', order, 'order_item', bad); throw new Error('accepted'); } catch (e) { same([e.status, e.details?.[0]?.code ?? e.errors?.[0]?.code ?? e.code], [400, 'NOT_ALLOWED'], 'refusal'); }
      same(await products.fill([{ ...products.item('A'), item: { ...products.item('A').item, flag: 'D' } }]), { created: 0, updated: 1 }, 'deleted in ERP');
      same((await api.get(head, 'product', products.a)).values.orderable, false, 'orderable');
      await expectCode(() => api.create(rep, 'order_item', { order, product: products.a, quantity: 1, unit_price: 1 }), 400);
      same(Number((await api.get(rep, 'order', order)).values.item_count), 2, 'count');
    });
    const abroad = await step('another company code: the ERP request is refused (ACTION_DISABLED)', async () => {
      const r = await api.action(repAbroad, 'opportunity', add('opportunity', (await api.create(repAbroad, 'opportunity', { name: `F16 abroad ${started}`, account: opp.acc, amount: 500 })).id), 'create_contract', { contract_date: today, ...PACKAGE });
      const id = add('contract', r.created.contract);
      await expectCode(() => api.action(repAbroad, 'contract', id, 'request_erp', {}), 403, 'ACTION_DISABLED');
      return id;
    });
    await step('another company code: after its payment plan, the internal approval goes to the branch head, who approves it (APPROVED)', async () => {
      await expectCode(() => api.action(repAbroad, 'contract', abroad, 'request_approval', {}), 409, 'RULE_ACTION_OFF');
      await api.lines(repAbroad, 'contract', abroad, 'payment_schedule', { rows: [plan(500, today)], removed: [] });
      (await childIds(repAbroad, 'payment_schedule', 'contract', abroad)).forEach(id => add('payment_schedule', id));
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
  finish('f16-check', 'F16 contracts, orders and payment schedules on company -1', { steps, started, cfg: ctx.cfg, reached: 'another company code: after its payment plan' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
