// F13b-3: the CRM copy of the relay rows, on a real PostgreSQL (PGlite).
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';
import { ErpRowStore } from './crm-erp-rows';

const row = (key: string, data: Record<string, string | null>, stamp = '2026-12-09T09:00:00.000', flag: string | null = null) =>
  ({ key, data, stamp, flag });

describe('ErpRowStore', () => {
  let db: TestDb, rows: ErpRowStore;
  beforeEach(async () => { db = await pgliteDb(); rows = new ErpRowStore(); });
  afterEach(() => db.close());

  it('inserts new rows, updates changed ones, leaves unchanged ones, per interface', async () => {
    expect(await db.transaction(q => rows.upsert(q, 'SDE100_CRM', [row('["01","C1","1"]', { amt: '10.000000' }), row('["01","C1","2"]', { amt: '5' })]))).toBe(2);
    expect(await db.transaction(q => rows.upsert(q, 'SDE100_CRM', [row('["01","C1","1"]', { amt: '10.000000' }), row('["01","C1","2"]', { amt: '6' }, undefined, 'D')]))).toBe(1);
    await db.transaction(q => rows.upsert(q, 'DMA100_CRM', [row('["I1"]', { itm_nm: 'x' })]));
    const got = await db.transaction(q => rows.get(q, 'SDE100_CRM', '["01","C1","2"]'));
    expect(got).toMatchObject({ data: { amt: '6' }, stamp: '2026-12-09T09:00:00.000', flag: 'D' });
    expect(await db.transaction(q => rows.count(q, 'SDE100_CRM'))).toBe(2);
  });

  it('refuses an interface key that is not a relay table name', async () => {
    await expect(db.transaction(q => rows.upsert(q, 'x; drop', []))).rejects.toThrow(/interface/);
  });
});
