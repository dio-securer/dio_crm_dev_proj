// Calculated fields (REQ-6) through the API on the SQLite fake: stored on create and update, recomputed from the whole
// record when only an input changes, and refused when a client tries to write one.
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineApiError } from './engine-records';

const u1 = caller('u1');
const FIELDS = 'metadata/objects/opportunity/fields.json';
/** The opportunity with two number inputs and two formulas over them (one reads the other). */
const withFormulas = () => editJson(readMetadata(), FIELDS, doc => {
  const f = (key: string, type: string, formula?: unknown) => ({ aliases: [], key, labelKey: 'opportunity.field.amount', required: false, system: false, type, ...(formula ? { formula } : {}) });
  doc.fields.push(
    f('discount', 'decimal'),
    f('net_amount', 'decimal', { op: 'sub', args: [{ field: 'amount' }, { field: 'discount' }] }),
    f('discount_rate', 'decimal', { op: 'round', scale: 1, arg: { op: 'mul', args: [{ op: 'div', args: [{ field: 'discount' }, { field: 'amount' }] }, { value: 100 }] } }),
  );
});

describe('engine API: calculated fields (REQ-6)', () => {
  it('stores the formulas on create and recomputes them when one input changes', async () => {
    const { api } = await engineFixture(withFormulas());
    const acc = await api.create(u1, 'account', { name: 'A' });
    const opp = await api.create(u1, 'opportunity', { name: 'O', account: acc.id, stage: 'DISCOVERY', amount: 1000, discount: 150 });
    expect(opp.values).toMatchObject({ net_amount: 850, discount_rate: 15 });
    const after = await api.update(u1, 'opportunity', opp.id, { discount: 250 });
    expect(after.values).toMatchObject({ amount: 1000, net_amount: 750, discount_rate: 25 });
    const cleared = await api.update(u1, 'opportunity', opp.id, { amount: null });
    expect(cleared.values).toMatchObject({ net_amount: null, discount_rate: null });
  });

  it('refuses a client value for a calculated field', async () => {
    const { api } = await engineFixture(withFormulas());
    const acc = await api.create(u1, 'account', { name: 'A' });
    const e = await api.create(u1, 'opportunity', { name: 'O', account: acc.id, stage: 'DISCOVERY', net_amount: 5 }).then(() => undefined, err => err);
    expect(e).toBeInstanceOf(EngineApiError);
    expect(e.errors).toEqual([{ code: 'READ_ONLY_FIELD', field: 'net_amount' }]);
  });
});
