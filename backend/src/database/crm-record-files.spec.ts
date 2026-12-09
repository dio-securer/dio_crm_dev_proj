// F14-4: the file rows and file events of engine records, on a real PostgreSQL (PGlite).
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';
import { RecordFiles } from './crm-record-files';

const AT = new Date('2026-12-09T05:00:00Z');
const file = (n: number, more: Partial<Record<string, unknown>> = {}) => ({ recordTable: 'crm_obj_account', recordId: 7, name: `f${n}.pdf`, extension: 'pdf',
  contentType: 'application/pdf', size: 100 * n, sha256: 'a'.repeat(64), storageKey: `01/account/2026/12/0000000${n}-0000-4000-8000-000000000000`, ...more });

describe('RecordFiles', () => {
  let db: TestDb, files: RecordFiles;
  beforeEach(async () => { db = await pgliteDb(); files = new RecordFiles(); });
  afterEach(() => db.close());

  it('lists the live files of one record of one company, newest first, and reads one only through its record', async () => {
    const a = await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(1), AT));
    const b = await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u2' }, file(2), new Date(AT.getTime() + 1000)));
    await db.transaction(q => files.insert(q, { companyId: 2, actor: 'x' }, file(3), AT));
    await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(4, { recordId: 8 }), AT));
    const list = await db.transaction(q => files.list(q, 1, 'crm_obj_account', 7));
    expect(list.map(f => [f.id, f.name, f.size, f.uploadedBy])).toEqual([[b.id, 'f2.pdf', 200, 'u2'], [a.id, 'f1.pdf', 100, 'u1']]);
    expect(await db.transaction(q => files.get(q, 1, 'crm_obj_account', 8, a.id))).toBeUndefined();
    expect(await db.transaction(q => files.get(q, 2, 'crm_obj_account', 7, a.id))).toBeUndefined();
    expect((await db.transaction(q => files.get(q, 1, 'crm_obj_account', 7, a.id)))?.storageKey).toBe(file(1).storageKey);
  });

  it('a deleted file leaves the list and the count but keeps its row; a record delete marks all of its files', async () => {
    const a = await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(1), AT));
    await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(2), AT));
    expect(await db.transaction(q => files.liveCount(q, 1, 'crm_obj_account', 7))).toBe(2);
    await db.transaction(q => files.markDeleted(q, { companyId: 1, actor: 'u9' }, a.id, AT));
    expect(await db.transaction(q => files.liveCount(q, 1, 'crm_obj_account', 7))).toBe(1);
    expect(await db.transaction(q => files.get(q, 1, 'crm_obj_account', 7, a.id))).toBeUndefined();
    expect(await db.transaction(q => files.markDeletedForRecord(q, { companyId: 1, actor: 'u9' }, 'crm_obj_account', 7, AT))).toBe(1);
    expect(await db.transaction(q => files.list(q, 1, 'crm_obj_account', 7))).toEqual([]);
    expect((await db.query('SELECT COUNT(*)::int AS n FROM crm_record_file')).recordset[0].n).toBe(2);
  });

  it('events are kept per record, newest first, and the bytes a person uploaded today are summed', async () => {
    const a = await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(1), AT));
    await db.transaction(q => files.event(q, { companyId: 1, actor: 'u2' }, a.id, 'DOWNLOAD', new Date(AT.getTime() + 5000)));
    const events = await db.transaction(q => files.events(q, 1, 'crm_obj_account', 7, 100));
    expect(events.map(e => [e.kind, e.by, e.name])).toEqual([['DOWNLOAD', 'u2', 'f1.pdf'], ['UPLOAD', 'u1', 'f1.pdf']]);
    await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(5), AT));
    expect(await db.transaction(q => files.bytesSince(q, 1, 'u1', new Date('2026-12-09T00:00:00Z')))).toBe(600);
    expect(await db.transaction(q => files.bytesSince(q, 1, 'u1', new Date('2026-12-10T00:00:00Z')))).toBe(0);
  });

  it('a storage key is used once', async () => {
    await db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(1), AT));
    await expect(db.transaction(q => files.insert(q, { companyId: 1, actor: 'u1' }, file(1), AT))).rejects.toThrow();
  });
});
