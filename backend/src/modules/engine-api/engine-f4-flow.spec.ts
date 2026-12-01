// The F4 real-database check's flow (scripts/meta-db/run-f4-check.mjs) on the SQLite fake, with the virtual org chart
// of company -1 as the approved chart: the lead workflow through the engine API, step for step. SYNTHETIC.
// Run on the F4 settings (leadApprovalOff); the same flow with approval is engine-approval.spec.ts.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));

describe('F4 flow on company -1 (synthetic twin of run-f4-check.mjs)', () => {
  it('moves a lead along the workflow, refuses direct and wrong-state changes, reverts by the head only, excludes with a reason', async () => {
    const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })), { approved: async () => chart });
    const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
    const rep = who('v-sales-gangnam-1', 'SALES_REP'), head = who('v-br-gangnam-head', 'BRANCH_MANAGER');
    const keys = async (actor: any, id: string) => (await api.available(actor, 'lead', id)).actions.sort();
    const lead = await api.create(rep, 'lead', { hospital_name: 'F4', keyman_surname: 'Check' });
    expect(lead.values.status).toBe('NEW');
    expect(await keys(rep, lead.id)).toEqual(['exclude', 'to_first_visit']);
    await expect(api.update(rep, 'lead', lead.id, { status: 'KEYMAN_MEETING' })).rejects.toMatchObject({ status: 400, code: 'STATE_CHANGE_NEEDS_ACTION' });
    await expect(api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {})).rejects.toMatchObject({ status: 409, code: 'ACTION_CONDITION' });
    // convert's own condition holds in NEW; the workflow allows it only from KEYMAN_MEETING.
    await expect(api.action(rep, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status).toBe('FIRST_VISIT');
    await expect(api.action(rep, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check' })).rejects.toMatchObject({ status: 403, code: 'ACTION_DENIED' });
    expect(await keys(head, lead.id)).toEqual(['exclude', 'revert_to_new', 'to_keyman_meeting']);
    expect((await api.action(head, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check revert' })).values).toMatchObject({ status: 'NEW', status_change_reason: 'F4 check revert' });
    for (const key of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, key, {});
    expect(await keys(rep, lead.id)).toEqual(['convert', 'exclude']);
    expect((await api.action(rep, 'lead', lead.id, 'convert', {})).values.status).toBe('CONVERTED');
    expect(await keys(head, lead.id)).toEqual([]);
    const other = await api.create(rep, 'lead', { hospital_name: 'F4 exclude' });
    await expect(api.action(rep, 'lead', other.id, 'exclude', { reason: '   ' })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    expect((await api.action(rep, 'lead', other.id, 'exclude', { reason: 'F4 check exclude' })).values).toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'F4 check exclude' });
    const status = (await api.history(rep, 'lead', lead.id)).changes.filter(c => c.field === 'status');
    expect(status.map(c => c.to)).toEqual(['NEW', 'FIRST_VISIT', 'NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONVERTED']);
    expect(status.map(c => c.by)).toEqual(['v-sales-gangnam-1', 'v-sales-gangnam-1', 'v-br-gangnam-head', 'v-sales-gangnam-1', 'v-sales-gangnam-1', 'v-sales-gangnam-1']);
    expect((await api.history(rep, 'lead', other.id)).changes.filter(c => c.field === 'status').map(c => c.to)).toEqual(['NEW', 'CONTACT_EXCLUDED']);
  });
});
