// F16-4: a record's child rows saved together: created, updated, removed and numbered in one transaction; a refusal
// names its row and nothing is kept; rows of another record and a parent under approval are refused.
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineApiError } from './engine-records';

const u1 = caller('u1');
const today = '2026-12-10';
const errorOf = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e as EngineApiError);
const row = (amount: number, more: Record<string, unknown> = {}) => ({ values: { method: 'BC527310', first_date: today, first_amount: amount, ...more } });

async function setup() {
  const { api } = await engineFixture(readMetadata());
  const acc = await api.create(u1, 'account', { name: 'A' });
  const contract = (amount: number) => api.create(u1, 'contract', { name: 'C', account: acc.id, contract_date: today, package_division: 'SD707100', package_type: 'SD700100', package_detail: 'SD702100', product_amount: amount, goods_amount: 0 });
  const plans = async (id: string) => (await api.list(u1, 'payment_schedule', { 'ref.contract': id })).items
    .sort((a, b) => Number(a.values.line_no) - Number(b.values.line_no)).map(r => [r.values.line_no, r.values.first_amount]);
  return { api, contract, plans };
}

describe('engine API: lines (F16-4)', () => {
  it('creates, updates, removes and numbers the rows together; the total follows', async () => {
    const { api, contract, plans } = await setup();
    const c = await contract(1000);
    expect(await api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: [row(300), row(300), row(400)], removed: [] })).toMatchObject({ created: 3 });
    expect(await plans(c.id)).toEqual([[1, 300], [2, 300], [3, 400]]);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ plan_total: 1000, plan_diff: 0 });
    const ids = (await api.list(u1, 'payment_schedule', { 'ref.contract': c.id })).items.sort((a, b) => Number(a.values.line_no) - Number(b.values.line_no)).map(r => r.id);
    // The third row first, the first removed, a new one last.
    const r = await api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: [{ id: ids[2], values: { first_amount: 500 } }, { id: ids[1], values: {} }, row(200)], removed: [ids[0]] });
    expect(r).toMatchObject({ created: 1, updated: 2, removed: 1 });
    expect(await plans(c.id)).toEqual([[1, 500], [2, 300], [3, 200]]);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ plan_total: 1000 });
  });

  it('a refused row names its place and keeps nothing', async () => {
    const { api, contract, plans } = await setup();
    const c = await contract(1000);
    const e = await errorOf(api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: [row(500), { values: { method: 'BC527310', first_amount: 500 } }], removed: [] }));
    expect(e?.code).toBe('INVALID_RECORD');
    expect(e?.errors).toEqual([{ code: 'REQUIRED', field: 'first_date', row: 1 }]);
    expect(await plans(c.id)).toEqual([]);
  });

  it('refuses a row of another record, an unknown table and a bad body', async () => {
    const { api, contract } = await setup();
    const c = await contract(1000), other = await contract(500);
    await api.lines(u1, 'contract', other.id, 'payment_schedule', { rows: [row(500)], removed: [] });
    const foreign = (await api.list(u1, 'payment_schedule', { 'ref.contract': other.id })).items[0].id;
    expect((await errorOf(api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: [{ id: foreign, values: {} }], removed: [] })))?.status).toBe(404);
    expect((await errorOf(api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: [], removed: [foreign] })))?.status).toBe(404);
    expect((await errorOf(api.lines(u1, 'contract', c.id, 'order', { rows: [], removed: [] })))?.code).toBe('LINES_NOT_FOUND');
    expect((await errorOf(api.lines(u1, 'contract', c.id, 'payment_schedule', { rows: 'x' })))?.code).toBe('INVALID_LINES');
    expect((await api.get(u1, 'contract', other.id)).values).toMatchObject({ plan_total: 500 });
  });
});
