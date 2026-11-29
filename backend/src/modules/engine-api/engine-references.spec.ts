// Reference values on plain create and update (F3-6 review): a reference must point at a record the writer can see
// (the target's read grant, row access and company), checked in the write's transaction. Synthetic (SQLite fake).
import { LEAD, caller, engineFixture } from '../../../test/support/engine-fixture';

const u1 = caller('u1'), u2 = caller('u2');
const refused = { status: 400, code: 'INVALID_RECORD' };

describe('engine API: references must point at visible records (F3-6)', () => {
  it('refuses a contact or an opportunity on a hidden account, a missing id and another company\'s account', async () => {
    const { api } = await engineFixture();
    const mine = await api.create(u1, 'account', { name: 'Mine' });
    const hidden = await api.create(u2, 'account', { name: 'Hidden' });
    const elsewhere = await api.create(caller('u1', 2), 'account', { name: 'Other company' });
    for (const id of [hidden.id, '999', elsewhere.id]) {
      await expect(api.create(u1, 'contact', { account: id, surname: 'K' })).rejects.toMatchObject({ ...refused, errors: [{ code: 'NOT_FOUND', field: 'account' }] });
      await expect(api.create(u1, 'opportunity', { name: 'O', account: id })).rejects.toMatchObject(refused);
    }
    expect((await api.list(u1, 'contact', {})).items).toEqual([]);
    expect((await api.create(u1, 'contact', { account: mine.id, surname: 'K' })).values.account).toBe(mine.id);
  });

  it('refuses an activity on a hidden lead', async () => {
    const { api } = await engineFixture();
    const theirs = await api.create(u2, 'lead', { ...LEAD, owner_name: 'u2' });
    await expect(api.create(u1, 'activity', { lead: theirs.id, activity_type: 'CALL', activity_date: '2026-11-29', subject: 's' })).rejects.toMatchObject(refused);
  });

  it('on update, checks the reference fields that change, and only those', async () => {
    const { api } = await engineFixture();
    const mine = await api.create(u1, 'account', { name: 'Mine' });
    const hidden = await api.create(u2, 'account', { name: 'Hidden' });
    const c = await api.create(u1, 'contact', { account: mine.id, surname: 'K' });
    await expect(api.update(u1, 'contact', c.id, { account: hidden.id })).rejects.toMatchObject(refused);
    expect((await api.get(u1, 'contact', c.id)).values.account).toBe(mine.id);
    expect((await api.update(u1, 'contact', c.id, { surname: 'L', account: mine.id })).values.surname).toBe('L');
  });
});
