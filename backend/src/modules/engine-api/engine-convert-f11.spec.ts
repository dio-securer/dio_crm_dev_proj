// Lead conversion with the F11-1 inputs (docs F11-설계 §F11-1), through the engine API: an existing contact of the chosen
// account instead of a new one, no opportunity on request, the opportunity's stage and close date from the inputs.
// SQLite fake, security settings, the lead approval off. SYNTHETIC.
import { caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';

const rep = caller('u1', 1, { roles: ['SALES_REP'] });
const setup = async () => {
  const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })));
  const ready = async () => {
    const lead = await api.create(rep, 'lead', { hospital_name: 'H', status: 'NEW', keyman_surname: 'Kim' });
    for (const step of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, step, {});
    return lead.id;
  };
  return { api, ready };
};

describe('engine API: lead conversion inputs (F11-1)', () => {
  it('links an existing contact of the chosen account and makes no new contact', async () => {
    const { api, ready } = await setup();
    const acc = await api.create(rep, 'account', { name: 'A' });
    const kim = await api.create(rep, 'contact', { account: acc.id, surname: 'Kim' });
    const r = await api.action(rep, 'lead', await ready(), 'convert', { existing_account: acc.id, existing_contact: kim.id });
    expect(r.created).toMatchObject({ account: null, contact: null });
    expect(r.values.converted_contact).toBe(kim.id);
    expect((await api.list(rep, 'contact', { 'ref.account': acc.id })).items.map(c => c.id)).toEqual([kim.id]);
    expect((await api.get(rep, 'contact', kim.id)).values.surname).toBe('Kim');
  });

  it('refuses a contact of another account, and a contact without an account', async () => {
    const { api, ready } = await setup();
    const acc = await api.create(rep, 'account', { name: 'A' }), other = await api.create(rep, 'account', { name: 'B' });
    const stranger = await api.create(rep, 'contact', { account: other.id, surname: 'Lee' });
    const id = await ready();
    const refused = { status: 400, code: 'INVALID_ACTION_INPUT', errors: [{ code: 'NOT_IN_PARENT', field: 'existing_contact' }] };
    await expect(api.action(rep, 'lead', id, 'convert', { existing_account: acc.id, existing_contact: stranger.id })).rejects.toMatchObject(refused);
    await expect(api.action(rep, 'lead', id, 'convert', { existing_contact: stranger.id })).rejects.toMatchObject(refused);
    expect((await api.get(rep, 'lead', id)).values.status).toBe('KEYMAN_MEETING');
  });

  it('skips the opportunity on request; otherwise takes its stage and close date from the inputs', async () => {
    const { api, ready } = await setup();
    const none = await api.action(rep, 'lead', await ready(), 'convert', { skip_opportunity: true });
    expect(none.created.opportunity).toBeNull();
    expect(none.values.converted_opportunity ?? null).toBeNull();
    expect(none.values.status).toBe('CONVERTED');
    const made = await api.action(rep, 'lead', await ready(), 'convert', { skip_opportunity: false, opportunity_stage: 'PROPOSAL', close_date: '2026-12-31' });
    expect((await api.get(rep, 'opportunity', made.created.opportunity!)).values).toMatchObject({ stage: 'PROPOSAL', close_date: '2026-12-31' });
    const plain = await api.action(rep, 'lead', await ready(), 'convert', {});
    expect((await api.get(rep, 'opportunity', plain.created.opportunity!)).values.stage).toBe('DISCOVERY');
    await expect(api.action(rep, 'lead', await ready(), 'convert', { opportunity_stage: 'NOPE', close_date: '2026-02-30', skip_opportunity: 'yes' }))
      .rejects.toMatchObject({ status: 400, errors: [{ code: 'BAD_ENUM', field: 'opportunity_stage' }, { code: 'TYPE', field: 'close_date' }, { code: 'TYPE', field: 'skip_opportunity' }] });
  });
});
