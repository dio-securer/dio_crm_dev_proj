// The change log of engine records (F3-5): the lead's exclusion history comes from it. Synthetic (SQLite fake).
import { LEAD, caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const u1 = caller('u1'), u2 = caller('u2');

describe('engine API: record history (F3-5)', () => {
  it('records each changed field with who and when, so an exclusion and its reason can be read back', async () => {
    const { api } = await engineFixture();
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
    const { api } = await engineFixture();
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.history(u2, 'lead', lead.id)).rejects.toMatchObject({ status: 404, code: 'RECORD_NOT_FOUND' });
    await expect(api.history(u1, 'lead', '999')).rejects.toMatchObject({ status: 404 });
    await expect(api.history(u1, 'lead', 'x')).rejects.toMatchObject({ status: 404 });
  });

  it('keeps one company apart from another', async () => {
    const { api } = await engineFixture(editJson(readMetadata(), 'metadata/objects/lead/access.json', d => { d.rules = [{ kind: 'all' }]; }));
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.history(caller('u1', 2), 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
  });
});
