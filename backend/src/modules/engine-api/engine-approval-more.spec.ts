// More approval paths (F5-3): what a reader sees of a request (states, inputs), a two-step route end to end with its
// notices, and a last approval while the published settings change (503, nothing written). SQLite fake. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, editJson, engineFixture, LEAD_APPROVAL, readMetadata } from '../../../test/support/engine-fixture';
import { SqlObjectRecords } from '../../database/crm-obj-store';
import { decideApproval } from './engine-approval-decide';
import { approvalBox, oneApproval } from './engine-approval-read';
import { myNotifications } from './engine-notifications';
import { EngineRecords } from './engine-records';
import { PublishedModels } from './published-model';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
const rep = who('v-sales-gangnam-1', 'SALES_REP'), head = who('v-br-gangnam-head', 'BRANCH_MANAGER'), div = who('v-div-cap-1-head', 'HQ_MANAGER');
const REASON = { reason: 'duplicate hospital' };
const approved = { approved: async () => chart };
const twoSteps = () => editJson(readMetadata({ security: true }), LEAD_APPROVAL, doc => {
  doc.routes[0].steps.push({ id: 'above', order: 2, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'next' }], dueBusinessDays: 0 });
});
const salesFields = (edit: (lead: Record<string, unknown>) => void) => editJson(readMetadata({ security: true }), 'metadata/security/permission-sets.json', doc => {
  for (const set of doc.items) if (set.key === 'lead_sales') edit(set.fields.lead);
});
const events = async (api: any, c: typeof rep) => (await myNotifications(api, c, { locale: 'en-US' })).items.map(n => n.eventKey);

async function asked(files = readMetadata({ security: true })) {
  const f = await engineFixture(files, approved);
  const api = f.api as any;
  const lead = await api.create(rep, 'lead', { hospital_name: 'More' });
  const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
  return { ...f, api, lead, requestId: approval.requestId as string };
}

describe('engine API: what a reader sees of a request (F5-3)', () => {
  it('states and inputs are shown to a reader who may read them', async () => {
    const { api, requestId } = await asked();
    expect(await oneApproval(api, rep, requestId)).toMatchObject({ fromState: 'NEW', toState: 'CONTACT_EXCLUDED', inputs: REASON });
  });

  it('no states for a reader who may not read the status field; no input whose target field they may not read', async () => {
    const { api, requestId, publish } = await asked();
    await publish(salesFields(lead => { lead.status = { read: false, edit: false }; lead.exclusion_reason = { read: false, edit: false }; }));
    expect(await oneApproval(api, rep, requestId)).toMatchObject({ fromState: null, toState: null, inputs: {} });
    expect((await approvalBox(api, rep, { box: 'mine' })).items[0]).toMatchObject({ fromState: null, inputs: {} });
    // The approver's own access is unchanged.
    expect(await oneApproval(api, head, requestId)).toMatchObject({ fromState: 'NEW', inputs: REASON });
  });

  it('the withdrawal answer follows the requester\'s access', async () => {
    const { api, requestId, publish } = await asked();
    await publish(salesFields(lead => { lead.status = { read: false, edit: false }; }));
    expect((await decideApproval(api, rep, requestId, 'cancel', {})).request).toMatchObject({ status: 'CANCELLED', fromState: null, toState: null, inputs: REASON });
  });
});

describe('engine API: a two-step route (F5-3/F5-4)', () => {
  it('the branch head advances it to the head above, who approves; each hears in turn and the record changes only at the end', async () => {
    const { api, lead, requestId } = await asked(twoSteps());
    expect(await events(api, head)).toEqual(['APPROVAL_REQUESTED']);
    const first = await decideApproval(api, head, requestId, 'approve', { comment: 'fine' });
    expect(first.request).toMatchObject({ status: 'PENDING', currentStep: 2, steps: [{ status: 'APPROVED', comment: 'fine' }, { approver: 'V-DIV-CAP-1-HEAD', status: 'PENDING' }] });
    expect(first.record).toBeUndefined();
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    await expect(api.update(rep, 'lead', lead.id, { phone: '1' })).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    await expect(decideApproval(api, head, requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'NOT_APPROVER' });
    expect(await events(api, div)).toEqual(['APPROVAL_REQUESTED']);
    expect((await api.available(div, 'lead', lead.id)).pending).toMatchObject({ approver: 'V-DIV-CAP-1-HEAD', isApprover: true });
    const done = await decideApproval(api, div, requestId, 'approve', {});
    expect(done).toMatchObject({ request: { status: 'APPROVED', closedBy: 'V-DIV-CAP-1-HEAD' }, record: { values: { status: 'CONTACT_EXCLUDED' } } });
    expect(await events(api, rep)).toEqual(['APPROVAL_APPROVED']);
  });

  it('withdrawn at the second step: only that step\'s approver hears of it', async () => {
    const { api, requestId } = await asked(twoSteps());
    await decideApproval(api, head, requestId, 'approve', {});
    await decideApproval(api, rep, requestId, 'cancel', { reason: 'not needed' });
    expect(await events(api, div)).toEqual(['APPROVAL_CANCELLED', 'APPROVAL_REQUESTED']);
    expect(await events(api, head)).toEqual(['APPROVAL_REQUESTED']);
    expect(await events(api, rep)).toEqual([]);
  });
});

describe('engine API: a last approval while the settings change (F5-3)', () => {
  it('is refused with 503 and writes nothing; the request stays open', async () => {
    const { api, lead, requestId, ports, db, publish } = await asked();
    // A server that read the current version and opened the lead, frozen at that moment.
    const held = (await new PublishedModels(ports).current())!;
    await held.shape('lead');
    const frozen = new EngineRecords({ current: async () => held }, new SqlObjectRecords(db), () => new Date(), approved);
    await publish(readMetadata({ security: true }));
    await expect(decideApproval(frozen, head, requestId, 'approve', {})).rejects.toMatchObject({ status: 503, code: 'PUBLISHED_METADATA_CHANGED' });
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    expect((await oneApproval(api, head, requestId)).status).toBe('PENDING');
    expect(await events(api, rep)).toEqual([]);
    expect((await decideApproval(api, head, requestId, 'approve', {})).request.status).toBe('APPROVED');
  });
});
