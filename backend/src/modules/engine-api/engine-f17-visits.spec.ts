// F17-4: visit statistics, idle accounts and an account's monthly visits, narrowed by row access and the company's
// visit settings (VISIT activities with an OUT time; 30 idle days).
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { recordTx } from '../../database/crm-obj-store';
import { userKey } from '@dio-crm/engine';
import { EngineVisits } from './engine-visits';

const CHART = { units: [{ id: 'dom', headUserId: 'h0' }, { id: 'gn', parentId: 'dom', headUserId: 'h1' }, { id: 'jn', parentId: 'dom' }],
  members: [{ userId: 'r1', unitId: 'gn' }, { userId: 'r2', unitId: 'gn' }, { userId: 'r3', unitId: 'jn' }, { userId: 'h1', unitId: 'gn' }, { userId: 'h0', unitId: 'dom' }] };
const top = caller('h0', 1, { roles: ['HQ_MANAGER'] }), head = caller('h1'), rep = (id: string) => caller(id, 1, { roles: ['SALES_REP'] });
const errorOf = (work: Promise<unknown>) => work.then(() => undefined, e => ({ status: e.status, code: e.code }));

async function setup() {
  const people = { names: async (_c: number, ids: readonly string[]) => new Map(ids.map(id => [userKey(id), `name ${id}`])),
    active: async (_c: number, ids: readonly string[]) => new Set<string>(ids.map(id => userKey(id))) };
  const s = await engineFixture(readMetadata({ security: true }), { approved: async () => CHART }, people);
  const rows = async (object: string, list: Record<string, unknown>[]) => {
    const { shape } = await s.api.shapeOf(object), scope = { companyId: 1, actor: 'seed' };
    return s.db.transaction(async q => { const ids: string[] = []; for (const v of list) ids.push(String((await recordTx(q, new Date()).insert(shape, scope, v as any)).id)); return ids; });
  };
  const [a1, a2, a3, a4] = await rows('account', [{ name: 'A1', owner_name: 'r1', acc_rating: 'V01' }, { name: 'A2', owner_name: 'r1', acc_rating: 'V02' },
    { name: 'A3', owner_name: 'r2', acc_rating: 'V01' }, { name: 'A4', owner_name: 'r3', acc_rating: 'V01' }]);
  const act = (owner: string, account: string, day: string, type = 'VISIT', out = true, stay?: number) => ({ subject: `${owner} ${day}`, activity_type: type,
    activity_date: day, owner_name: owner, account, ...(out ? { out_at: `${day}T05:00:00.000Z` } : {}), ...(stay !== undefined ? { stay_minutes: stay } : {}) });
  await rows('activity', [act('r1', a1, '2026-11-03', 'VISIT', true, 30), act('r1', a1, '2026-11-20', 'VISIT', true, 50), act('r1', a2, '2026-11-10', 'VISIT', false),
    act('r1', a2, '2026-11-11', 'CALL'), act('r2', a3, '2026-10-01', 'VISIT', true, 20), act('r3', a4, '2026-11-05', 'VISIT', true, 10)]);
  return { visits: new EngineVisits(s.api, s.db), ids: { a1, a2, a3, a4 } };
}

describe('visit statistics (F17-4)', () => {
  it('counts VISIT activities with an OUT time per owner, within what the caller reads', async () => {
    const { visits } = await setup();
    const all = await visits.stats(top, {});
    expect(all).toMatchObject({ from: '2026-11-01', to: '2026-11-28', rule: { types: ['VISIT'], requiresOut: true }, total: { visits: 3, accounts: 2, avgStay: 30 } });
    expect(all.rows.map(r => [r.owner, r.ownerName, r.unitId, r.visits, r.accounts, r.avgStay, r.lastVisit]))
      .toEqual([['r1', 'name r1', 'gn', 2, 1, 40, '2026-11-20'], ['r3', 'name r3', 'jn', 1, 1, 10, '2026-11-05']]);
    expect(all.units.map(u => u.id)).toEqual(['dom', 'gn', 'jn']);
    expect((await visits.stats(head, {})).rows.map(r => r.owner)).toEqual(['r1']);
    expect((await visits.stats(top, { unit: 'jn' })).rows.map(r => r.owner)).toEqual(['r3']);
    expect((await visits.stats(top, { grade: 'V02' })).total.visits).toBe(0);
    expect((await visits.stats(top, { from: '2026-10-01', to: '2026-10-31' })).rows.map(r => [r.owner, r.visits])).toEqual([['r2', 1]]);
    expect(await errorOf(visits.stats(top, { from: '2026-12-01', to: '2026-11-01' }))).toEqual({ status: 400, code: 'BAD_PERIOD' });
    expect(await errorOf(visits.stats(top, { grade: "x' OR 1=1" }))).toEqual({ status: 400, code: 'BAD_QUERY' });
  });

  it('lists the accounts not visited for 30 days, never-visited first, and counts them', async () => {
    const { visits, ids } = await setup();
    const idle = await visits.idle(top, {});
    expect(idle).toMatchObject({ days: 30, cutoff: '2026-10-29', total: 2 });
    expect(idle.items.map(r => [r.id, r.lastVisit, r.daysSince, r.ownerName])).toEqual([[ids.a2, null, null, 'name r1'], [ids.a3, '2026-10-01', 58, 'name r2']]);
    expect((await visits.idle(rep('r1'), { mine: 'true' })).items.map(r => r.id)).toEqual([ids.a2]);
    expect((await visits.idle(top, { days: '60' })).total).toBe(1);
    expect((await visits.idle(top, { limit: '0' })).items).toEqual([]);
  });

  it('counts an account visits of the last twelve months, only for an account the caller reads', async () => {
    const { visits, ids } = await setup();
    const m = await visits.monthly(top, ids.a1);
    expect([m.months.length, m.months[0], m.months[11]]).toEqual([12, { month: '2025-12', visits: 0 }, { month: '2026-11', visits: 2 }]);
    expect(await errorOf(visits.monthly(rep('r3'), ids.a1))).toMatchObject({ status: 404 });
  });
});
