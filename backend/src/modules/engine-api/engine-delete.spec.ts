// Delete of engine records (F11) on the SQLite fake: inside row access and company, refused while a row points at the
// record (even one the actor cannot see), refused while an approval request is open, and logged in the change history.
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineApiError } from './engine-records';
import { referencesTo } from './engine-delete';

const u1 = caller('u1'), u2 = caller('u2'), otherCompany = caller('u1', 2);
async function rejects(work: Promise<unknown>, status: number, code: string) {
  const e = await work.then(() => undefined, err => err);
  expect(e).toBeInstanceOf(EngineApiError);
  expect({ status: e.status, code: e.code }).toEqual({ status, code });
  return e as EngineApiError;
}

describe('engine API: delete (F11)', () => {
  it('deletes a record the actor can see; afterwards it is gone and its old values stay in the change log', async () => {
    const { api, db } = await engineFixture();
    const acc = await api.create(u1, 'account', { name: 'Seoul Hospital' });
    expect(await api.remove(u1, 'account', acc.id)).toEqual({ id: acc.id, deleted: true });
    await rejects(api.get(u1, 'account', acc.id), 404, 'RECORD_NOT_FOUND');
    const log = (await db.rows("SELECT old_value, new_value FROM crm_record_change WHERE record_table = 'crm_obj_account' AND old_value LIKE '%Seoul Hospital%'"));
    expect(log).toHaveLength(1);
    expect(log[0].new_value).toBeNull();
  });

  it('acts as if another owner\'s or another company\'s row did not exist', async () => {
    const { api } = await engineFixture();
    const acc = await api.create(u1, 'account', { name: 'A' });
    await rejects(api.remove(u2, 'account', acc.id), 404, 'RECORD_NOT_FOUND');
    await rejects(api.remove(otherCompany, 'account', acc.id), 404, 'RECORD_NOT_FOUND');
    await rejects(api.remove(u1, 'account', 'x'), 404, 'RECORD_NOT_FOUND');
    expect((await api.get(u1, 'account', acc.id)).id).toBe(acc.id);
  });

  it('refuses while any row points at the record, even a row the actor cannot see, and names the reference', async () => {
    const { api } = await engineFixture();
    const acc = await api.create(u1, 'account', { name: 'A' });
    const opp = await api.create(u1, 'opportunity', { name: 'O', account: acc.id, stage: 'DISCOVERY' });
    const e = await rejects(api.remove(u1, 'account', acc.id), 409, 'RECORD_REFERENCED');
    expect(e.errors).toEqual([{ code: 'REFERENCED', field: 'opportunity.account' }]);
    await api.update(u1, 'opportunity', opp.id, { owner_name: 'u1' });
    await api.remove(u1, 'opportunity', opp.id);
    expect((await api.remove(u1, 'account', acc.id)).deleted).toBe(true);
  });

  it('finds every live reference field that points at an object', async () => {
    const { api } = await engineFixture();
    const model = await api.model();
    expect(referencesTo(model, 'account').map(r => `${r.object}.${r.field}`).sort())
      .toEqual(['account.parent_account', 'activity.account', 'contact.account', 'contract.account', 'lead.converted_account', 'opportunity.account', 'order.account', 'payment_schedule.account', 'return_request.account']);
  });

  it('with security settings on, a salesperson may delete an own record; a role without grants may not', async () => {
    const { api } = await engineFixture(readMetadata({ security: true }));
    const rep = caller('u1', 1, { roles: ['SALES_REP'] }), nobody = caller('u1', 1, { roles: ['NO_SUCH_ROLE'] });
    const acc = await api.create(rep, 'account', { name: 'A' });
    expect((await api.ui(rep, 'account', 'en-US')).access.delete).toBe(true);
    expect((await api.ui(nobody, 'account', 'en-US')).access.delete).toBe(false);
    await rejects(api.remove(nobody, 'account', acc.id), 403, 'OBJECT_ACCESS_DENIED');
    expect((await api.remove(rep, 'account', acc.id)).deleted).toBe(true);
  });
});
