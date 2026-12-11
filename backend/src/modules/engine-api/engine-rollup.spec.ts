// F16-3: totals over child records through the API: a contract's payment plan total and an order's line total follow
// every create, update, move and delete of a child row; the difference formula follows the total; nobody writes a total;
// the ERP request and the internal approval stay off until the plans add up to the contract amount.
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineApiError } from './engine-records';

const u1 = caller('u1');
const today = '2026-12-10';
const contractOf = async (api: any, amount: number) => {
  const acc = await api.create(u1, 'account', { name: 'A' });
  return api.create(u1, 'contract', { name: 'C', account: acc.id, contract_date: today, package_division: 'SD707100', package_type: 'SD700100', package_detail: 'SD702100', product_amount: amount, goods_amount: 0 });
};
const plan = (api: any, contract: string, amount: number) => api.create(u1, 'payment_schedule', { contract, method: 'BC527310', first_date: today, first_amount: amount });
const errorOf = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e as EngineApiError);

describe('engine API: rollups (F16-3)', () => {
  it('keeps the payment plan total and the difference in step with every plan write', async () => {
    const { api } = await engineFixture(readMetadata());
    const c = await contractOf(api, 1000);
    const other = await contractOf(api, 500);
    const p1 = await plan(api, c.id, 300);
    const p2 = await plan(api, c.id, 500);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ amount: 1000, plan_total: 800, plan_diff: 200 });
    await api.update(u1, 'payment_schedule', p2.id, { first_amount: 700 });
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ plan_total: 1000, plan_diff: 0 });
    // Moving a plan to another contract changes both totals.
    await api.update(u1, 'payment_schedule', p1.id, { contract: other.id });
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ plan_total: 700, plan_diff: 300 });
    expect((await api.get(u1, 'contract', other.id)).values).toMatchObject({ plan_total: 300, plan_diff: 200 });
    await api.remove(u1, 'payment_schedule', p2.id);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ plan_total: 0, plan_diff: 1000 });
  });

  it('refuses a client value for a total', async () => {
    const { api } = await engineFixture(readMetadata());
    const c = await contractOf(api, 1000);
    const e = await errorOf(api.update(u1, 'contract', c.id, { plan_total: 1000 }));
    expect(e?.errors).toEqual([{ code: 'READ_ONLY_FIELD', field: 'plan_total' }]);
  });

  it('counts and sums the lines of an order', async () => {
    const { api } = await engineFixture(readMetadata());
    const c = await contractOf(api, 1000);
    // An order takes only an approved contract (F16-5).
    const erp = caller('u1', 1, { permissions: ['contract.request', 'contract.erp_result'] });
    await plan(api, c.id, 1000);
    await api.action(erp, 'contract', c.id, 'request_erp', {});
    await api.action(erp, 'contract', c.id, 'erp_approve', { erp_contract_no: 'E1' });
    const order = await api.create(u1, 'order', { name: 'O', contract: c.id, account: c.values.account, order_date: today, delivery_type: 'BC9121' });
    const product = await api.create(u1, 'product', { name: 'P', item_code: 'P1', orderable: true });
    await api.create(u1, 'order_item', { order: order.id, product: product.id, quantity: 2, unit_price: 100 });
    await api.create(u1, 'order_item', { order: order.id, product: product.id, quantity: 1, unit_price: 50 });
    expect((await api.get(u1, 'order', order.id)).values).toMatchObject({ item_total: 250, item_count: 2 });
  });

  it('keeps the ERP request off until the plans add up to the contract amount', async () => {
    const { api } = await engineFixture(readMetadata());
    const c = await contractOf(api, 1000);
    const hq = caller('u1', 1, { permissions: ['contract.request'] });
    expect((await errorOf(api.action(hq, 'contract', c.id, 'request_erp', {})))?.code).toBe('RULE_ACTION_OFF');
    await plan(api, c.id, 600);
    expect((await errorOf(api.action(hq, 'contract', c.id, 'request_erp', {})))?.code).toBe('RULE_ACTION_OFF');
    await plan(api, c.id, 400);
    expect((await api.action(hq, 'contract', c.id, 'request_erp', {})).values.status).toBe('REQUESTED');
  });
});
