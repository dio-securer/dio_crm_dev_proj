// F17-2, F17-3: sales targets (allocation rows with the parent's period, one target per period and subject, only target
// managers write) and the home screen's targets and results (ERP sales for the ERP company, orders for the others).
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { recordTx } from '../../database/crm-obj-store';
import { userKey } from '@dio-crm/engine';
import { EngineTargets } from './engine-targets';

const admin = (id = 'adm', company = 1) => caller(id, company, { roles: ['CRM_ADMIN'] });
const head = caller('h1'), rep = (id: string, company = 1) => caller(id, company, { roles: ['SALES_REP'] });
const CHART = { units: [{ id: 'dom', headUserId: 'h0' }, { id: 'gn', parentId: 'dom', headUserId: 'h1' }, { id: 'jn', parentId: 'dom' }],
  members: [{ userId: 'r1', unitId: 'gn' }, { userId: 'r2', unitId: 'gn' }, { userId: 'r3', unitId: 'jn' }, { userId: 'h1', unitId: 'gn' }] };
const errorOf = (work: Promise<unknown>) => work.then(() => undefined, e => ({ status: e.status, code: e.code, errors: e.errors }));
const show = (p: Promise<any>) => p.catch(e => { throw new Error(JSON.stringify([e.code, e.errors])); });

async function setup(files = readMetadata({ security: true })) {
  const people = { names: async () => new Map<string, string>(), active: async (_c: number, ids: readonly string[]) => new Set<string>(ids.map(id => userKey(id))) };
  const s = await engineFixture(files, { approved: async () => CHART }, people);
  return { ...s, targets: new EngineTargets(s.api, s.db) };
}
type S = Awaited<ReturnType<typeof setup>>;
const company = (s: S, by = admin(), amount = 1000) =>
  s.api.create(by, 'sales_target', { name: '2026-12 법인', period_type: 'MONTH', period_start: '2026-12-01', level: 'COMPANY', amount });

describe('sales targets (F17-2)', () => {
  it('lets a target manager allocate rows that take the parent period, totals them and refuses a second target', async () => {
    const s = await setup();
    const top = await company(s);
    await show(s.api.lines(admin(), 'sales_target', top.id, 'sales_target', { rows: [
      { values: { name: '강남', level: 'UNIT', unit_id: 'gn', amount: 600 } }, { values: { name: '종로', level: 'UNIT', unit_id: 'jn', amount: 300 } }], removed: [] }));
    const after = await s.api.get(admin(), 'sales_target', top.id);
    expect(after.values).toMatchObject({ allocated: 900, unallocated: 100 });
    const rows = (await s.api.list(admin(), 'sales_target', { view: 'all' })).items.filter(r => r.values.parent === top.id);
    expect(rows.map(r => [r.values.period_type, r.values.period_start, r.values.line_no])).toEqual([['MONTH', '2026-12-01', 1], ['MONTH', '2026-12-01', 2]]);
    expect(await errorOf(company(s))).toMatchObject({ status: 409, code: 'DUPLICATE_RECORD' });
    expect(await errorOf(s.api.create(admin(), 'sales_target', { name: 'x', period_type: 'MONTH', period_start: '2026-12-01', level: 'UNIT', unit_id: 'gn', amount: 1 })))
      .toMatchObject({ status: 409, code: 'DUPLICATE_RECORD' });
    // Another month, or another company, is another target.
    await s.api.create(admin(), 'sales_target', { name: '2027-01', period_type: 'MONTH', period_start: '2027-01-01', level: 'COMPANY', amount: 1 });
    await company(s, admin('adm', 2));
  });

  it('shows targets to everyone in the company read-only and lets only target managers write', async () => {
    const s = await setup();
    const top = await company(s);
    expect(await s.api.get(rep('r1'), 'sales_target', top.id)).toMatchObject({ id: top.id, readOnly: true });
    expect(await errorOf(company(s, head))).toMatchObject({ status: 403 });
    expect(await errorOf(s.api.update(head, 'sales_target', top.id, { amount: 5 }))).toMatchObject({ status: 403 });
    expect(await errorOf(s.api.get(admin('adm', 2), 'sales_target', top.id))).toMatchObject({ status: 404 });
  });
});

describe('targets and results of the home screen (F17-3)', () => {
  async function targets(s: S, by = admin()) {
    const top = await company(s, by, 1000);
    await s.api.lines(by, 'sales_target', top.id, 'sales_target', { rows: [
      { values: { name: '강남', level: 'UNIT', unit_id: 'gn', amount: 500 } }, { values: { name: '종로', level: 'UNIT', unit_id: 'jn', amount: 400 } },
      { values: { name: 'r1', level: 'USER', user_id: 'r1', amount: 200 } }], removed: [] });
  }
  /** Writes record rows straight into the table (orders need an approved contract otherwise). */
  async function rows(s: S, object: string, companyId: number, list: Record<string, unknown>[]) {
    const { shape } = await s.api.shapeOf(object), scope = { companyId, actor: 'seed' };
    await s.db.transaction(async q => { for (const v of list) await recordTx(q, new Date()).insert(shape, scope, v as any); });
  }

  it('measures the ERP company by the ERP sales of the accounts each rep owns, by unit and company', async () => {
    const s = await setup();
    await targets(s);
    await rows(s, 'account', 1, [{ name: 'A', erp_code: 'C1', owner_name: 'r1' }, { name: 'B', erp_code: 'C2', owner_name: 'r3' }]);
    const sale = (no: string, cust: string, day: string, amt: string) => ({ key: JSON.stringify(['01', no]), stamp: null, flag: null,
      data: { co_cd: '01', cust_cd: cust, sal_no: no, sal_dt: `${day} 00:00:00`, sal_amt: amt, tot_amt: '999999' } });
    await s.db.transaction(q => new ErpRowStore().upsert(q, 'SDD100_CRM', [sale('S1', 'C1', '2026-12-03', '150'), sale('S2', 'C1', '2026-12-31', '50.5'),
      sale('S3', 'C2', '2026-12-10', '100'), sale('S4', 'C9', '2026-12-11', '30'), sale('S5', 'C1', '2026-11-30', '7000'),
      { ...sale('S6', 'C1', '2026-12-04', '1'), data: { ...sale('S6', 'C1', '2026-12-04', '1').data, co_cd: '49' } }]));
    const view = await s.targets.summary(admin(), { day: '2026-12-15', today: '2026-12-10' });
    expect(view).toMatchObject({ basis: 'erp_sales', period: { type: 'MONTH', from: '2026-12-01', to: '2026-12-31', days: 31, daysLeft: 22 },
      company: { target: 1000, actual: 330.5, rate: 33.1 }, asOf: expect.any(String) });
    expect(view.units.map(u => [u.unitId, u.actual, u.rate, u.rank])).toEqual([['gn', 200.5, 40.1, 1], ['jn', 100, 25, 2]]);
    const mine = await s.targets.summary(rep('r1'), { day: '2026-12-15', today: '2026-12-10' });
    expect(mine.me).toMatchObject({ userId: 'r1', target: 200, actual: 200.5, rate: 100.3 });
    expect(mine.units.map(u => u.unitId)).toEqual(['gn']);
    expect((await s.targets.summary(head, { day: '2026-12-15' })).units.map(u => u.unitId)).toEqual(['gn']);
    expect((await s.targets.summary(caller('h0', 1, { roles: ['HQ_MANAGER'] }), { day: '2026-12-15' })).units.map(u => u.unitId)).toEqual(['gn', 'jn']);
  });

  it('measures a company without the ERP by its order totals, per order owner and order date', async () => {
    const s = await setup();
    await targets(s, admin('adm', 2));
    await rows(s, 'order', 2, [{ name: 'O1', order_date: '2026-12-02', owner_name: 'r1', item_total: 120 }, { name: 'O2', order_date: '2026-12-20', owner_name: 'r3', item_total: 80 },
      { name: 'O3', order_date: '2027-01-02', owner_name: 'r1', item_total: 999 }]);
    await rows(s, 'order', 1, [{ name: 'X', order_date: '2026-12-02', owner_name: 'r1', item_total: 5 }]);
    const view = await s.targets.summary(admin('adm', 2), { day: '2026-12-01', today: '2027-01-05' });
    expect(view).toMatchObject({ basis: 'order_amount', asOf: null, company: { actual: 200, rate: 20 }, period: { daysLeft: 0 } });
    expect(view.units.map(u => [u.unitId, u.actual])).toEqual([['gn', 120], ['jn', 80]]);
  });

  it('can measure by approved contracts, and answers quarters', async () => {
    const files = editJson(readMetadata({ security: true }), 'metadata/settings.json', d => { d.items.find((i: any) => i.key === 'target_actual_basis').value = 'contract_amount'; });
    const s = await setup(files);
    await rows(s, 'contract', 2, [{ name: 'C1', contract_date: '2026-11-02', owner_name: 'r1', product_amount: 70, goods_amount: 0, status: 'APPROVED' },
      { name: 'C2', contract_date: '2026-12-02', owner_name: 'r1', product_amount: 30, goods_amount: 0, status: 'DRAFT' }]);
    const view = await s.targets.summary(rep('r1', 2), { type: 'QUARTER', day: '2026-11-15', today: '2026-11-15' });
    expect(view).toMatchObject({ basis: 'contract_amount', period: { from: '2026-10-01', to: '2026-12-31', days: 92, daysLeft: 47 },
      company: { target: null, actual: 70, rate: null }, me: { actual: 70, target: null }, units: [] });
    expect(await errorOf(s.targets.summary(rep('r1', 2), { type: 'YEAR' }))).toMatchObject({ status: 400, code: 'BAD_PERIOD' });
    expect(await errorOf(s.targets.summary(rep('r1', 2), { day: '2026-02-30' }))).toMatchObject({ status: 400, code: 'BAD_PERIOD' });
  });
});
