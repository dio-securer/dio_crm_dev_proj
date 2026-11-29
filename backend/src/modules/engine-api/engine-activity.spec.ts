// Lead activities as a metadata object (F3-5): metadata/objects/activity refers to the lead, so the lead screen model
// offers it as a related list, and the rows that point at a lead come back inside row access. Synthetic (SQLite fake).
import { LEAD, caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const u1 = caller('u1'), u2 = caller('u2');
const visit = (lead: string, subject: string) => ({ lead, activity_type: 'VISIT', activity_date: '2026-11-28', subject, owner_name: 'u1' });

describe('engine API: lead activities (F3-5)', () => {
  it('lists the activities of one lead as its related list, inside row access', async () => {
    const { api } = await engineFixture();
    const a = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    const b = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await api.create(u1, 'activity', visit(a.id, 'first'));
    await api.create(u1, 'activity', visit(b.id, 'other lead'));
    // F3-6: u2 cannot attach an activity to u1's lead; u2's activity on their own lead stays out of u1's list.
    await expect(api.create(u2, 'activity', { ...visit(a.id, 'not mine'), owner_name: 'u2' })).rejects.toMatchObject({ status: 400 });
    const c = await api.create(u2, 'lead', { ...LEAD, owner_name: 'u2' });
    await api.create(u2, 'activity', { ...visit(c.id, 'not mine'), owner_name: 'u2' });
    const subjects = (await api.list(u1, 'activity', { 'ref.lead': a.id })).items.map(r => r.values.subject);
    expect(subjects).toEqual(['first']);
    const ui = await api.ui(u1, 'lead', 'en-US');
    expect(JSON.stringify(ui)).toContain('"activity"');
    expect((await api.ui(u1, 'activity', 'ko-KR')).object.label).toBe('활동');
  });

  it('refuses an activity type outside the code group and a missing subject', async () => {
    const { api } = await engineFixture();
    const a = await api.create(u1, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.create(u1, 'activity', { ...visit(a.id, 'x'), activity_type: 'PARTY' })).rejects.toMatchObject({ status: 400 });
    const { subject, ...noSubject } = visit(a.id, 'x');
    await expect(api.create(u1, 'activity', noSubject)).rejects.toMatchObject({ status: 400 });
    expect(readMetadata().some(f => f.path === 'metadata/objects/activity/access.json')).toBe(true);
  });
});

describe('engine API: owner values are stored trimmed (F3-4 review)', () => {
  it('trims the owner on create and update, so counts and lists agree', async () => {
    const { api } = await engineFixture();
    const a = await api.create(u1, 'lead', { ...LEAD, owner_name: '  u1 ' });
    expect(a.values.owner_name).toBe('u1');
    const b = await api.update(u1, 'lead', String(a.id), { owner_name: 'u1   ' });
    expect(b.values.owner_name).toBe('u1');
    const counts = await api.counts(u1, 'lead', { field: 'status' });
    expect(counts.total).toBe((await api.list(u1, 'lead', {})).items.length);
  });
});
