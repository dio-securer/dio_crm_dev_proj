// The change log of engine records (F3-5): the lead's exclusion history comes from it. Synthetic (SQLite fake).
import { LEAD, caller, editJson, engineFixture, readMetadata, leadWorkflowOff } from '../../../test/support/engine-fixture';

const u1 = caller('u1'), u2 = caller('u2');

describe('engine API: record history (F3-5)', () => {
  it('records each changed field with who and when, so an exclusion and its reason can be read back', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await api.update(u1, 'lead', lead.id, { status: 'CONTACT_EXCLUDED', exclusion_reason: 'closed' });
    await api.update(u1, 'lead', lead.id, { status: 'CONTACT_EXCLUDED' });
    const { changes } = await api.history(u1, 'lead', lead.id);
    const status = changes.filter(c => c.field === 'status').map(c => [c.from, c.to]);
    expect(status).toEqual([[null, 'NEW'], ['NEW', 'CONTACT_EXCLUDED']]);
    expect(changes.find(c => c.field === 'exclusion_reason')).toMatchObject({ from: null, to: 'closed', by: 'u1', at: '2026-11-28T01:02:03.000Z' });
    expect(changes.some(c => c.field === 'updated_at')).toBe(false);
  });

  it('is closed to someone who cannot read the record, and to unknown ids', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.history(u2, 'lead', lead.id)).rejects.toMatchObject({ status: 404, code: 'RECORD_NOT_FOUND' });
    await expect(api.history(u1, 'lead', '999')).rejects.toMatchObject({ status: 404 });
    await expect(api.history(u1, 'lead', 'x')).rejects.toMatchObject({ status: 404 });
  });

  it('keeps one company apart from another', async () => {
    const { api } = await engineFixture(editJson(leadWorkflowOff(readMetadata()), 'metadata/objects/lead/access.json', d => { d.rules = [{ kind: 'all' }]; }));
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.history(caller('u1', 2), 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('engine API: a change table made at c37f5be (keyed by field_key) is migrated (F3-5)', () => {
  it('gets field_column, accepts writes again, and hides the old rows instead of guessing their field', async () => {
    const { api, db } = await engineFixture(leadWorkflowOff(readMetadata()));
    db.raw.exec(`CREATE TABLE [crm_record_change] ([id] INTEGER PRIMARY KEY AUTOINCREMENT, [company_id] BIGINT NOT NULL, [record_table] NVARCHAR(128) NOT NULL, [record_id] BIGINT NOT NULL, [field_key] NVARCHAR(100) NOT NULL, [old_value] TEXT NULL, [new_value] TEXT NULL, [changed_at] DATETIME2(3) NOT NULL, [changed_by] NVARCHAR(100) NOT NULL)`);
    db.raw.exec(`INSERT INTO [crm_record_change] ([company_id], [record_table], [record_id], [field_key], [old_value], [new_value], [changed_at], [changed_by]) VALUES (1, 'crm_obj_lead', 1, 'phone', NULL, '"old secret"', '2026-11-01T00:00:00.000Z', 'u9')`);
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1', phone: '010' });
    expect(lead.id).toBe('1');
    const { changes } = await api.history(u1, 'lead', lead.id);
    expect(changes.find(c => c.field === 'phone')).toMatchObject({ from: null, to: '010', by: 'u1' });
    expect(JSON.stringify(changes)).not.toContain('old secret');
    const cols = db.raw.prepare('PRAGMA table_info(crm_record_change)').all().map((c: any) => `${c.name}${c.notnull ? '!' : ''}`);
    expect(cols).toEqual(expect.arrayContaining(['field_key', 'field_column']));
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM crm_record_change').get()).toEqual({ n: expect.any(Number) });
    await api.update(u1, 'lead', lead.id, { phone: '011' });
    expect((await api.history(u1, 'lead', lead.id)).changes.filter(c => c.field === 'phone').map(c => c.to)).toEqual(['010', '011']);
  });
});
