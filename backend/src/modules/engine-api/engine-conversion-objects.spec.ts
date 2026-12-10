// The conversion objects (F3-6 step 1): account, contact and opportunity are settings objects with the lead's row access.
// Without security settings (the fixture's default) row access alone decides; with them, the approved roles (step 5).
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const u1 = caller('u1'), u2 = caller('u2');

describe('engine API: account, contact and opportunity (F3-6 step 1)', () => {
  it('link contact and opportunity to an account, inside row access', async () => {
    const { api } = await engineFixture();
    const acc = await api.create(u1, 'account', { name: 'Seoul Hospital' });
    await api.create(u1, 'contact', { account: acc.id, surname: 'Kim' });
    await api.create(u1, 'opportunity', { name: 'Seoul PACS', account: acc.id, stage: 'DISCOVERY' });
    expect((await api.list(u1, 'contact', { 'ref.account': acc.id })).items.map(r => r.values.surname)).toEqual(['Kim']);
    expect((await api.list(u2, 'opportunity', { 'ref.account': acc.id })).items).toEqual([]);
    const ui = await api.ui(u1, 'account', 'en-US');
    expect(ui.related.map(r => `${r.object}.${r.field}`).sort()).toEqual(['account.parent_account', 'activity.account', 'contact.account', 'contract.account', 'opportunity.account', 'order.account', 'payment_schedule.account', 'return_request.account', 'lead.converted_account'].sort());
  });

  it('keeps the lead\'s converted_* fields read-only, and opens the objects to roles as approved (F3-6 step 5)', async () => {
    const { api } = await engineFixture();
    await expect(api.create(u1, 'lead', { hospital_name: 'H', status: 'NEW', owner_name: 'u1', converted_account: '1' })).rejects.toMatchObject({ status: 400 });
    const secured = await engineFixture(readMetadata({ security: true }));
    const rep = caller('u1', 1, { roles: ['SALES_REP'] });
    for (const o of ['account', 'contact', 'opportunity']) expect((await secured.api.ui(rep, o, 'en-US')).access).toMatchObject({ read: true, create: true, ownerChange: false });
    expect((await secured.api.ui(caller('u1', 1, { roles: ['NO_SUCH_ROLE'] }), 'account', 'en-US')).access).toMatchObject({ read: false, create: false, ownerChange: false });
  });
});
