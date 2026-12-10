// F15-1: exchanges and returns of an account: created in the first state, items as lines with a count, the flow, others
// in the company read and comment only (read-only rule), another company sees nothing.
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineComments } from './engine-comments';

const P = { permissions: ['return_request.status.change'] };
const u1 = caller('u1', 1, P), u2 = caller('u2', 1, P), other = caller('u1', 2, P);
const errorOf = (p: Promise<unknown>) => p.then(() => undefined, (e: { status: number; code: string }) => ({ status: e.status, code: e.code }));

async function setup() {
  const f = await engineFixture(readMetadata());
  const acc = await f.api.create(u1, 'account', { name: 'Ankara Dental' });
  const made = await f.api.create(u1, 'return_request', { name: 'Broken drill', account: acc.id, kind: 'RETURN', received_on: '2026-12-10', reason: 'DEFECT' });
  return { ...f, acc, made, comments: new EngineComments(f.api, f.db) };
}

describe('exchanges and returns (F15-1)', () => {
  it('starts received, takes item lines with a count, and moves through the flow', async () => {
    const s = await setup();
    expect(s.made.values).toMatchObject({ status: 'RECEIVED', kind: 'RETURN', owner_name: 'u1' });
    await s.api.lines(u1, 'return_request', s.made.id, 'return_item', { rows: [{ values: { item_name: 'Drill A', quantity: 2 } }, { values: { item_name: 'Drill B', quantity: 1 } }], removed: [] });
    expect((await s.api.get(u1, 'return_request', s.made.id)).values.item_count).toBe(2);
    expect((await s.api.available(u1, 'return_request', s.made.id)).actions).toEqual(['start']);
    await s.api.action(u1, 'return_request', s.made.id, 'start', {});
    await s.api.update(u1, 'return_request', s.made.id, { result: 'Replaced with a new drill' });
    await s.api.action(u1, 'return_request', s.made.id, 'complete', {});
    expect((await s.api.get(u1, 'return_request', s.made.id)).values).toMatchObject({ status: 'DONE', result: 'Replaced with a new drill' });
    expect((await s.api.list(u1, 'return_request', { 'ref.account': s.acc.id })).items.map(r => r.id)).toEqual([s.made.id]);
  });

  it('another salesperson reads and comments but cannot change, and another company sees nothing', async () => {
    const s = await setup();
    expect(await s.api.get(u2, 'return_request', s.made.id)).toMatchObject({ readOnly: true });
    expect(await errorOf(s.api.update(u2, 'return_request', s.made.id, { result: 'x' }))).toEqual({ status: 404, code: 'RECORD_NOT_FOUND' });
    expect(await errorOf(s.api.lines(u2, 'return_request', s.made.id, 'return_item', { rows: [{ values: { item_name: 'X', quantity: 1 } }], removed: [] }))).toMatchObject({ status: 404 });
    expect((await s.api.available(u2, 'return_request', s.made.id)).actions).toEqual([]);
    expect(await errorOf(s.api.action(u2, 'return_request', s.made.id, 'start', {}))).toMatchObject({ status: 404 });
    await s.comments.add(u2, 'return_request', s.made.id, { body: 'Customer called again' });
    expect((await s.comments.list(u1, 'return_request', s.made.id)).items.map(c => [c.createdBy, c.body])).toEqual([['u2', 'Customer called again']]);
    expect(await errorOf(s.api.get(other, 'return_request', s.made.id))).toEqual({ status: 404, code: 'RECORD_NOT_FOUND' });
  });

  it('the ERP return number is a head office field; elsewhere it leaves the screens', async () => {
    const s = await setup();
    const fields = (ui: { fields: { key: string }[] }) => ui.fields.map(f => f.key);
    expect(fields(await s.api.ui(u1, 'return_request', 'ko-KR'))).toEqual(expect.arrayContaining(['erp_ref', 'from_erp']));
    expect(fields(await s.api.ui(other, 'return_request', 'ko-KR'))).not.toContain('erp_ref');
  });
});
