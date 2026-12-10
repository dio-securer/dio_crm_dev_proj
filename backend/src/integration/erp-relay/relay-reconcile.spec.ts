// F13b-4: the full pass reads every key of a receive table and marks the CRM copies whose key is no longer on the relay DB.
import { pgliteDb } from '../../../test/support/pglite-db';
import type { TestDb } from '../../../test/support/pglite-db';
import type { RelayColumn } from '@dio-crm/engine';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { ErpSyncStore } from '../../database/crm-erp-sync';
import { reconcile } from './relay-reconcile';
import type { RelayRow } from './relay-db.tsql';

const col = (table: string, column: string): RelayColumn => ({ table, column, type: 'varchar', length: 20, precision: null, scale: null, nullable: true });
const key = (no: string) => ({ co_cd: '01', cont_no: 'C1', col_no: no, __stamp: '2026-12-09T08:00:00.000' });
function fakeRelay(keys: RelayRow[]) {
  const asked: string[][] = [];
  return {
    asked,
    columns: async () => ['co_cd', 'cont_no', 'col_no', 'amt', 'itrg_cdt'].map(c => col('SDE100_CRM', c)),
    readSince: async (_t: string, c: RelayColumn[], _s: string, _a: string | null, _b: number, onRows: (r: RelayRow[]) => Promise<void>) => {
      asked.push(c.map(x => x.column)); await onRows(keys); return keys.length;
    },
  };
}

describe('the ERP worker full pass (F13b-4)', () => {
  let db: TestDb;
  beforeEach(async () => { db = await pgliteDb(); });
  afterEach(() => db.close());
  const rows = new ErpRowStore();
  const put = (no: string) => db.transaction(q => rows.upsert(q, 'SDE100_CRM', [{ key: `["01","C1","${no}"]`, data: { col_no: no }, stamp: null, flag: null }]));

  it('reads the key columns only, marks the rows gone from the relay, counts the keys the copy lacks, and records the run', async () => {
    await put('1'); await put('2');
    const relay = fakeRelay([key('1'), key('3')]);
    const r = await reconcile(relay, db, { owner: 'w1', leaseMs: 60000, batch: 100, tables: ['SDE100_CRM'] });
    expect(r).toEqual([{ table: 'SDE100_CRM', seen: 2, gone: 1, missing: 1, error: null }]);
    expect(relay.asked).toEqual([['co_cd', 'cont_no', 'col_no']]);
    expect(await db.transaction(q => rows.goneKeys(q, 'SDE100_CRM'))).toEqual(['["01","C1","2"]']);
    const [run] = await db.transaction(q => new ErpSyncStore().runs(q, 'SDE100_CRM', 1));
    expect(run).toMatchObject({ read: 2, written: 1, errorCode: null });
  });

  it('clears the mark when a gone key comes back', async () => {
    await put('1');
    await reconcile(fakeRelay([]), db, { owner: 'w1', leaseMs: 60000, batch: 100, tables: ['SDE100_CRM'] });
    expect(await db.transaction(q => rows.goneKeys(q, 'SDE100_CRM'))).toHaveLength(1);
    const r = await reconcile(fakeRelay([key('1')]), db, { owner: 'w1', leaseMs: 60000, batch: 100, tables: ['SDE100_CRM'] });
    expect(r[0]).toMatchObject({ gone: 0, missing: 0 });
    expect(await db.transaction(q => rows.goneKeys(q, 'SDE100_CRM'))).toEqual([]);
  });
});
