// F16-5: a reference field's referenceFilter narrows the picker and the save: an order only on an approved, open contract,
// an order line only of an orderable product that is not discontinued; the product picker also finds item codes.
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { lookupRecords } from './engine-lookup';
import { EngineApiError } from './engine-records';

const u1 = caller('u1', 1, { permissions: ['contract.request', 'contract.erp_result'] });
const today = '2026-12-10';
const errorOf = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e as EngineApiError);

async function setup() {
  const { api } = await engineFixture(readMetadata());
  const acc = await api.create(u1, 'account', { name: 'A' });
  const contract = async (name: string, approve: boolean) => {
    const c = await api.create(u1, 'contract', { name, account: acc.id, contract_date: today, package_division: 'SD707100', package_type: 'SD700100', package_detail: 'SD702100', product_amount: 100, goods_amount: 0 });
    if (approve) {
      await api.create(u1, 'payment_schedule', { contract: c.id, method: 'BC527310', first_date: today, first_amount: 100 });
      await api.action(u1, 'contract', c.id, 'request_erp', {});
      await api.action(u1, 'contract', c.id, 'erp_approve', { erp_contract_no: `E-${name}` });
    }
    return c.id;
  };
  return { api, acc: acc.id, contract };
}

describe('engine API: narrowed pickers (F16-5)', () => {
  it('offers and accepts only approved contracts for an order', async () => {
    const { api, acc, contract } = await setup();
    const draft = await contract('Draft', false), approved = await contract('Approved', true);
    expect((await lookupRecords(api, u1, 'contract', {})).items.map(h => h.name).sort()).toEqual(['Approved', 'Draft']);
    expect((await lookupRecords(api, u1, 'contract', { for: 'order.contract' })).items.map(h => h.name)).toEqual(['Approved']);
    const order = { name: 'O', account: acc, order_date: today, delivery_type: 'BC9121' };
    const e = await errorOf(api.create(u1, 'order', { ...order, contract: draft }));
    expect(e?.errors).toEqual([{ code: 'NOT_ALLOWED', field: 'contract' }]);
    expect((await api.create(u1, 'order', { ...order, contract: approved })).values.contract).toBe(approved);
  });

  it('offers only orderable products, by name or item code', async () => {
    const { api } = await setup();
    await api.create(u1, 'product', { name: 'Implant A', item_code: 'IMP-001', orderable: true });
    await api.create(u1, 'product', { name: 'Implant B', item_code: 'IMP-002', orderable: true, discontinued: true });
    await api.create(u1, 'product', { name: 'Implant C', item_code: 'IMP-003' });
    expect((await lookupRecords(api, u1, 'product', { q: 'imp-00', for: 'order_item.product' })).items.map(h => h.name)).toEqual(['Implant A']);
    expect((await lookupRecords(api, u1, 'product', { q: 'IMP-003' })).items.map(h => h.name)).toEqual(['Implant C']);
  });

  it('refuses a `for` that is not a reference to this object', async () => {
    const { api } = await setup();
    expect((await errorOf(lookupRecords(api, u1, 'contract', { for: 'order.account' })))?.code).toBe('BAD_FILTER');
    expect((await errorOf(lookupRecords(api, u1, 'contract', { for: 'nope' })))?.code).toBe('BAD_FILTER');
  });
});
