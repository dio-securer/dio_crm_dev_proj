// The HIRA sync exclusion flag (F3-5): one common read-only lead field for every company; nobody writes it on screen.
import { LEAD, caller, engineFixture } from '../../../test/support/engine-fixture';

const u1 = caller('u1');

describe('engine API: HIRA exclusion flag (F3-5)', () => {
  it('is on the lead, shown read-only, and refused on create and update', async () => {
    const { api } = await engineFixture();
    const ui = await api.ui(u1, 'lead', 'en-US');
    expect(ui.fields.find(f => f.key === 'hira_sync_exclude_yn')).toMatchObject({ type: 'boolean', label: 'Excluded from HIRA sync', readOnly: true });
    const lead = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    expect(lead.values.hira_sync_exclude_yn).toBeNull();
    await expect(api.create(u1, 'lead', { ...LEAD, owner_name: 'u1', hira_sync_exclude_yn: true })).rejects.toMatchObject({ status: 400 });
    await expect(api.update(u1, 'lead', lead.id, { hira_sync_exclude_yn: true })).rejects.toMatchObject({ status: 400 });
  });
});
