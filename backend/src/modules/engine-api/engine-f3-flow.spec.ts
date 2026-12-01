// The F3 real-database check's flow (scripts/meta-db/run-f3-check.mjs) on the SQLite fake, with the virtual org chart
// of company -1 as the approved chart: hierarchy, conversion and history through the engine API. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));

describe('F3 flow on company -1 (synthetic twin of run-f3-check.mjs)', () => {
  it('head sees the branch, the outsider does not; conversion once; history by the salesperson', async () => {
    const { api } = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
    const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
    const rep = who('v-sales-gangnam-1', 'SALES_REP'), head = who('v-br-gangnam-head', 'BRANCH_MANAGER'), outsider = who('v-sales-jongno-1', 'SALES_REP');
    const lead = await api.create(rep, 'lead', { hospital_name: 'F3', status: 'NEW', keyman_surname: 'Check' });
    expect((await api.get(head, 'lead', lead.id)).id).toBe(lead.id);
    await expect(api.get(outsider, 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
    // With the lead workflow on (F4-3), conversion runs from KEYMAN_MEETING: the salesperson moves the lead there first.
    for (const step of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, step, {});
    const r = await api.action(rep, 'lead', lead.id, 'convert', {});
    expect(r.values.status).toBe('CONVERTED');
    await expect(api.action(rep, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 409 });
    expect((await api.get(head, 'opportunity', r.created.opportunity!)).values.source_lead).toBe(lead.id);
    await expect(api.get(outsider, 'opportunity', r.created.opportunity!)).rejects.toMatchObject({ status: 404 });
    await expect(api.create(outsider, 'contact', { account: r.created.account, surname: 'x' })).rejects.toMatchObject({ status: 400 });
    const status = (await api.history(rep, 'lead', lead.id)).changes.filter(c => c.field === 'status');
    expect(status.map(c => [c.to, c.by])).toEqual(['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONVERTED'].map(to => [to, 'v-sales-gangnam-1']));
    await expect(api.history(outsider, 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
  });
});
