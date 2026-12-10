// F13b-2: the ERP worker's read positions, leases and run records, on a real PostgreSQL (PGlite).
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';
import { ErpSyncStore } from './crm-erp-sync';

describe('ErpSyncStore', () => {
  let db: TestDb, store: ErpSyncStore;
  beforeEach(async () => { db = await pgliteDb(); store = new ErpSyncStore(); });
  afterEach(() => db.close());
  const t = <T>(work: Parameters<TestDb['transaction']>[0]) => db.transaction(work) as Promise<T>;

  it('one worker holds a table at a time; another gets it only after the lease ends or is released', async () => {
    const a = await t(q => store.claim(q, 'SDE100_CRM', 'w1', 60000));
    expect(a).toMatchObject({ interfaceKey: 'SDE100_CRM', cursor: null, failures: 0 });
    expect(await t(q => store.claim(q, 'SDE100_CRM', 'w2', 60000))).toBeNull();
    expect(await t(q => store.claim(q, 'SDE100_CRM', 'w1', 60000))).not.toBeNull();
    await t(q => store.release(q, 'SDE100_CRM', 'w1'));
    expect(await t(q => store.claim(q, 'SDE100_CRM', 'w2', 60000))).not.toBeNull();
    await db.query(`UPDATE "crm_erp_sync_state" SET "lease_until" = now() - interval '1 second'`);
    expect(await t(q => store.claim(q, 'SDE100_CRM', 'w3', 60000))).not.toBeNull();
  });

  it('only the lease holder moves the position; a finished run is recorded with counts and resets the failures', async () => {
    await t(q => store.claim(q, 'DMA100_CRM', 'w1', 60000));
    expect(await t(q => store.advance(q, 'DMA100_CRM', 'w2', '2026-12-09T09:00:00.000'))).toBe(false);
    expect(await t(q => store.advance(q, 'DMA100_CRM', 'w1', '2026-12-09T09:00:00.000'))).toBe(true);
    await t(q => store.failed(q, 'DMA100_CRM', 'w1'));
    expect((await t<{ failures: number }>(q => store.claim(q, 'DMA100_CRM', 'w1', 60000))).failures).toBe(1);
    const run = await t<string>(q => store.recordRun(q, { interfaceKey: 'DMA100_CRM', owner: 'w1', started: new Date('2026-12-09T09:00:00Z'),
      finished: new Date('2026-12-09T09:00:05Z'), read: 12, written: 12, errorCode: null }));
    expect(run).toMatch(/^\d+$/);
    await t(q => store.succeeded(q, 'DMA100_CRM', 'w1'));
    const s = await t<{ cursor: string; failures: number }>(q => store.claim(q, 'DMA100_CRM', 'w1', 60000));
    expect([s.cursor, s.failures]).toEqual(['2026-12-09T09:00:00.000', 0]);
    expect(await t(q => store.runs(q, 'DMA100_CRM', 10))).toEqual([expect.objectContaining({ read: 12, written: 12, errorCode: null })]);
  });

  it('with onlyIfDue, a table is taken only once its next time has come', async () => {
    await t(q => store.claim(q, 'DMA100_CRM', 'w1', 60000));
    await t(q => store.scheduleNext(q, 'DMA100_CRM', 'w1', 60));
    await t(q => store.release(q, 'DMA100_CRM', 'w1'));
    expect(await t(q => store.claim(q, 'DMA100_CRM', 'w1', 60000, true))).toBeNull();
    expect(await t(q => store.claim(q, 'DMA100_CRM', 'w1', 60000))).not.toBeNull();
    await db.query(`UPDATE "crm_erp_sync_state" SET "next_due_at" = now() - interval '1 second', "lease_owner" = NULL`);
    expect(await t(q => store.claim(q, 'DMA100_CRM', 'w1', 60000, true))).not.toBeNull();
  });

  it('refuses an error code that is not a short code, so no row content reaches the run record', async () => {
    await expect(t(q => store.recordRun(q, { interfaceKey: 'X', owner: 'w', started: new Date(), finished: new Date(), read: 0, written: 0,
      errorCode: 'Violation of key: value (123, hosp)' }))).rejects.toThrow(/error code/);
  });
});
