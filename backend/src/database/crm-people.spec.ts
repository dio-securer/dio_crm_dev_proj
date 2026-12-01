// crm-people.ts (F5-3): names by public id inside one company; ids that are not GUIDs are never sent to SQL. SYNTHETIC.
import { CrmPeople } from './crm-people';

const A = '0a1b2c3d-0000-4000-8000-00000000000a', B = '0A1B2C3D-0000-4000-8000-00000000000B';

describe('crm-people', () => {
  it('reads user_name by public id in the company, case-insensitively, and skips ids that are not GUIDs', async () => {
    const calls: { text: string; params: Record<string, unknown> }[] = [];
    const people = new CrmPeople({ query: async (text, params = {}) => {
      calls.push({ text, params });
      return { recordset: [{ public_id: A.toUpperCase(), user_name: 'Kim' }, { public_id: B, user_name: '  ' }] };
    } });
    const names = await people.names(7, [A, A.toUpperCase(), B, 'v-sales-gangnam-1']);
    expect([...names]).toEqual([[A.toUpperCase(), 'Kim']]);
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toMatch(/FROM dbo\.crm_user WHERE company_id = @company AND deleted_yn = 0 AND public_id IN \(@p0, @p1\)/);
    expect(calls[0].params).toEqual({ company: 7, p0: A.toUpperCase(), p1: B });
  });

  it('sends nothing when no id is a GUID', async () => {
    const people = new CrmPeople({ query: async () => { throw new Error('no query expected'); } });
    expect((await people.names(7, ['v-dom-head', ''])).size).toBe(0);
  });
});
