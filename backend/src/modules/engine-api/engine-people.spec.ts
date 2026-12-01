// Names in approval and notification answers (F5-3/F5-4): the requester's and approvers' names from the people source,
// the id when there is none or the lookup fails. SQLite fake, virtual org chart, a stub people source. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { userKey } from '@dio-crm/engine';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import type { PeopleSource } from '../../database/crm-people';
import { decideApproval } from './engine-approval-decide';
import { approvalBox, oneApproval, recordApprovals } from './engine-approval-read';
import { myNotifications } from './engine-notifications';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] }), head = caller('v-br-gangnam-head', -1, { roles: ['BRANCH_MANAGER'] });
const book: Record<string, string> = { 'V-SALES-GANGNAM-1': 'Rep Kim' };
const stub = (fail = false): PeopleSource => ({ names: async (company, ids) => {
  if (fail) throw new Error('db down');
  return new Map(company === -1 ? ids.map(userKey).filter(id => book[id]).map(id => [id, book[id]] as [string, string]) : []);
} });

async function setup(people: PeopleSource) {
  const f = await engineFixture(readMetadata({ security: true }), { approved: async () => chart }, people);
  const api = f.api as any;
  const lead = await api.create(rep, 'lead', { hospital_name: 'Names' });
  const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', { reason: 'dup' });
  return { api, lead, requestId: approval.requestId as string };
}

describe('engine API: people names (F5-3/F5-4)', () => {
  it('approval answers carry names, the id where there is no name', async () => {
    const { api, lead, requestId } = await setup(stub());
    const named = { requester: 'V-SALES-GANGNAM-1', requesterName: 'Rep Kim', steps: [{ approver: 'V-BR-GANGNAM-HEAD', approverName: 'V-BR-GANGNAM-HEAD' }] };
    expect(await oneApproval(api, head, requestId)).toMatchObject(named);
    expect((await approvalBox(api, head, { box: 'todo' })).items[0]).toMatchObject(named);
    expect((await recordApprovals(api, rep, 'lead', lead.id)).items[0]).toMatchObject(named);
    expect((await api.available(head, 'lead', lead.id)).pending).toMatchObject({ requesterName: 'Rep Kim', approverName: 'V-BR-GANGNAM-HEAD' });
    const [notice] = (await myNotifications(api, head, { locale: 'en-US' })).items;
    expect(notice).toMatchObject({ actor: 'V-SALES-GANGNAM-1', actorName: 'Rep Kim' });
    expect(notice.text).toContain('Rep Kim');
    expect((await decideApproval(api, head, requestId, 'approve', {})).request).toMatchObject({ ...named, status: 'APPROVED' });
  });

  it('a failed lookup shows ids and does not fail the answer', async () => {
    const { api, requestId } = await setup(stub(true));
    expect(await oneApproval(api, head, requestId)).toMatchObject({ requesterName: 'V-SALES-GANGNAM-1', steps: [{ approverName: 'V-BR-GANGNAM-HEAD' }] });
    expect((await myNotifications(api, head, { locale: 'en-US' })).items[0].text).toContain('V-SALES-GANGNAM-1');
  });
});
