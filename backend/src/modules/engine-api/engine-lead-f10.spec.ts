// The lead as the current CRM manual has it (F10-6, docs/framework/design/F10-lead.md §7), through the engine API: value
// formats (phone, e-mail, business number, user), choices and the district under its province, the key person rule from
// the key person meeting on, and the exclusion reason as a choice with a detail. SQLite fake, stub people. SYNTHETIC.
import type { PeopleSource } from '../../database/crm-people';
import { caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';

const GUID = '6F9619FF-8B86-D011-B42D-00C04FC964FF';
const people: PeopleSource = {
  names: async () => new Map(),
  active: async (company, ids) => new Set(company === 1 ? ids.map(i => i.toUpperCase()).filter(i => i === GUID) : []),
};
const sales = caller(GUID, 1, { roles: ['SALES_REP'] });
const real = () => engineFixture(leadApprovalOff(readMetadata({ security: true, lead: 'real' })), undefined, people);

describe('engine API: the F10 lead (F10-6)', () => {
  it('checks formats and choices, keeps the district under its province, and fills the owner', async () => {
    const { api } = await real();
    await expect(api.create(sales, 'lead', { hospital_name: 'H', phone: '010', keyman_email: 'nope', business_no: '123-45-67890', keyman_type: 'DENTIST' }))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_RECORD' });
    const made = await api.create(sales, 'lead', { hospital_name: 'H', phone: '01012345678', business_no: '1234567891', keyman_type: 'DOCTOR', sido: '11', sigungu: '11680' });
    expect(made.values).toMatchObject({ phone: '010-1234-5678', business_no: '123-45-67891', keyman_type: 'DOCTOR', sido: '11', sigungu: '11680', owner_name: GUID });
    await expect(api.update(sales, 'lead', made.id, { sido: '26' })).rejects.toMatchObject({ status: 400, errors: [{ code: 'PARENT_MISMATCH', field: 'sigungu' }] });
  });

  it('the key person surname is required from the key person meeting on, also when an action moves the lead there', async () => {
    const { api } = await real();
    const lead = await api.create(sales, 'lead', { hospital_name: 'H' });
    await api.action(sales, 'lead', lead.id, 'to_first_visit', {});
    await expect(api.action(sales, 'lead', lead.id, 'to_keyman_meeting', {})).rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED', errors: [{ code: 'RULE_REQUIRED', field: 'keyman_surname', rule: 'keyman_name' }] });
    expect((await api.get(sales, 'lead', lead.id)).values.status).toBe('FIRST_VISIT');
    await api.update(sales, 'lead', lead.id, { keyman_surname: 'Kim' });
    expect((await api.action(sales, 'lead', lead.id, 'to_keyman_meeting', {})).values.status).toBe('KEYMAN_MEETING');
  });

  it('exclusion: the reason is one of the choices and required; the detail is kept', async () => {
    const { api } = await real();
    const lead = await api.create(sales, 'lead', { hospital_name: 'H' });
    await expect(api.action(sales, 'lead', lead.id, 'exclude', { reason: 'closed' })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT', errors: [{ code: 'BAD_ENUM', field: 'reason' }] });
    await expect(api.action(sales, 'lead', lead.id, 'exclude', { detail: 'x' })).rejects.toMatchObject({ status: 400, errors: [{ code: 'REQUIRED', field: 'reason' }] });
    expect((await api.action(sales, 'lead', lead.id, 'exclude', { reason: 'OTHER', detail: ' Closed down ' })).values)
      .toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'OTHER', exclusion_detail: 'Closed down' });
  });
});
