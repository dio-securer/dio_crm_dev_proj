// F13b-3: one pass of the worker over the receive tables, with a relay in memory and the CRM tables on PGlite.
import { pgliteDb } from '../../../test/support/pglite-db';
import type { TestDb } from '../../../test/support/pglite-db';
import type { RelayColumn } from '@dio-crm/engine';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { ErpSyncStore } from '../../database/crm-erp-sync';
import { runOnce } from './relay-worker';
import type { RelayRow } from './relay-db.tsql';

const col = (table: string, column: string): RelayColumn => ({ table, column, type: 'varchar', length: 20, precision: null, scale: null, nullable: true });
function fakeRelay(rows: Record<string, (RelayRow & { __stamp: string })[]>, now = '2026-12-09T10:00:00.000') {
  const reads: { table: string; after: string | null }[] = [];
  return {
    reads,
    now: async () => now,
    columns: async () => [col('SDE100_CRM', 'co_cd'), col('SDE100_CRM', 'cont_no'), col('SDE100_CRM', 'col_no'), col('SDE100_CRM', 'intg_com'),
      col('SDE100_CRM', 'itrg_cdt'), col('DMA100_CRM', 'itm_cd'), col('DMA100_CRM', 'itrg_cdt')],
    readSince: async (table: string, _c: RelayColumn[], _s: string, after: string | null, _b: number, onRows: (r: RelayRow[]) => Promise<void>) => {
      reads.push({ table, after });
      const list = (rows[table] ?? []).filter(r => after === null || r.__stamp > after);
      if (list.length) await onRows(list);
      return list.length;
    },
  };
}
const sde = (no: string, stamp: string, flag: string | null = null) => ({ co_cd: '01', cont_no: 'C1', col_no: no, intg_com: flag, itrg_cdt: stamp, __stamp: stamp });

describe('the ERP worker pass (F13b-3)', () => {
  let db: TestDb;
  beforeEach(async () => { db = await pgliteDb(); });
  afterEach(() => db.close());
  const opts = { owner: 'w1', leaseMs: 60000, lagMs: 30 * 60000, batch: 100, tables: ['SDE100_CRM', 'DMA100_CRM'] };

  it('copies the rows, moves the read position up to the lag, records the run; the next pass reads after it', async () => {
    const relay = fakeRelay({ SDE100_CRM: [sde('1', '2026-12-09T08:00:00.000'), sde('2', '2026-12-09T09:50:00.000', 'D')] });
    const r = await runOnce(relay, db, opts);
    expect(r).toEqual([{ table: 'SDE100_CRM', read: 2, written: 2, cursor: '2026-12-09T09:30:00.000', error: null },
      { table: 'DMA100_CRM', read: 0, written: 0, cursor: null, error: null }]);
    const rows = new ErpRowStore();
    expect(await db.transaction(q => rows.get(q, 'SDE100_CRM', '["01","C1","2"]'))).toMatchObject({ flag: 'D', stamp: '2026-12-09T09:50:00.000' });
    expect((await db.transaction(q => new ErpSyncStore().runs(q, 'SDE100_CRM', 5)))[0]).toMatchObject({ read: 2, written: 2, errorCode: null });
    await runOnce(relay, db, opts);
    expect(relay.reads.filter(x => x.table === 'SDE100_CRM').map(x => x.after)).toEqual([null, '2026-12-09T09:30:00.000']);
  });

  it('on schedule, reads a table again only when it is due', async () => {
    const relay = fakeRelay({ SDE100_CRM: [sde('1', '2026-12-09T08:00:00.000')] });
    const sched = { ...opts, onSchedule: true };
    expect((await runOnce(relay, db, sched)).map(r => r.table)).toEqual(['SDE100_CRM', 'DMA100_CRM']);
    expect(await runOnce(relay, db, sched)).toEqual([]);
  });

  it('skips a table another worker holds, and records a failed read by its code without moving the position', async () => {
    await db.transaction(q => new ErpSyncStore().claim(q, 'DMA100_CRM', 'other', 60000));
    const relay = fakeRelay({ SDE100_CRM: [sde('1', '2026-12-09T08:00:00.000')] });
    relay.readSince = async () => { throw Object.assign(new Error('secret row text'), { code: 'ETIMEOUT' }); };
    const r = await runOnce(relay, db, opts);
    expect(r).toEqual([{ table: 'SDE100_CRM', read: 0, written: 0, cursor: null, error: 'ETIMEOUT' }, { table: 'DMA100_CRM', read: 0, written: 0, cursor: null, error: 'LEASED' }]);
    const run = (await db.transaction(q => new ErpSyncStore().runs(q, 'SDE100_CRM', 5)))[0];
    expect(run.errorCode).toBe('ETIMEOUT');
  });
});
