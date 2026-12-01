// Approval of lead actions (F5-3, docs/framework/design/F5-approval.md) on the SQLite fake, with the repository settings and
// the virtual org chart of company -1 as the approved chart. Exclusion and reverts go to the head of the requester's unit;
// the record is locked while a request is open; the last approval runs the transition as the requester. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { decideApproval } from './engine-approval-decide';
import { approvalBox, oneApproval, recordApprovals } from './engine-approval-read';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
const rep = who('v-sales-gangnam-1', 'SALES_REP'), rep2 = who('v-sales-gangnam-2', 'SALES_REP'), outsider = who('v-sales-jongno-1', 'SALES_REP');
const head = who('v-br-gangnam-head', 'BRANCH_MANAGER'), div = who('v-div-cap-1-head', 'HQ_MANAGER'), top = who('v-dom-head', 'HQ_MANAGER');
const REASON = { reason: 'duplicate hospital' };

async function setup(files = readMetadata({ security: true })) {
  const f = await engineFixture(files, { approved: async () => chart });
  const lead = await f.api.create(rep, 'lead', { hospital_name: 'F5' });
  // Typed loosely: an action answer has `approval` only when it went to approval.
  return { ...f, api: f.api as any, lead };
}
const statusOf = async (api: any, id: string) => (await api.get(rep, 'lead', id)).values.status;

describe('engine API: approval of lead actions (F5-3)', () => {
  it('an exclusion asks the branch head and changes nothing; the record is locked until the request closes', async () => {
    const { api, lead } = await setup();
    const asked = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    expect(asked).toMatchObject({ id: lead.id, created: {}, approval: { status: 'PENDING', approver: 'V-BR-GANGNAM-HEAD' } });
    expect(asked.values.status).toBe('NEW');
    expect(await statusOf(api, lead.id)).toBe('NEW');
    await expect(api.update(rep, 'lead', lead.id, { phone: '010' })).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    await expect(api.action(rep, 'lead', lead.id, 'to_first_visit', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    await expect(api.action(rep, 'lead', lead.id, 'exclude', REASON)).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    const available = await api.available(rep, 'lead', lead.id);
    expect(available).toEqual({ id: lead.id, actions: [], approvalActions: [], pending: expect.objectContaining({ requestId: asked.approval.requestId, actionKey: 'exclude', approver: 'V-BR-GANGNAM-HEAD', isRequester: true, isApprover: false }) });
    expect((await api.available(head, 'lead', lead.id)).pending.isApprover).toBe(true);
  });

  it('the input is checked when asking: a missing reason is refused and nothing is written', async () => {
    const { api, lead } = await setup();
    await expect(api.action(rep, 'lead', lead.id, 'exclude', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    expect((await api.available(rep, 'lead', lead.id)).pending).toBeNull();
  });

  it('the head approves: the lead is excluded, the history names the requester, the request is closed', async () => {
    const { api, lead } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    const done = await decideApproval(api, head, approval.requestId, 'approve', { comment: 'ok' });
    expect(done.request).toMatchObject({ status: 'APPROVED', closedBy: 'V-BR-GANGNAM-HEAD', steps: [{ status: 'APPROVED', comment: 'ok', approver: 'V-BR-GANGNAM-HEAD' }] });
    expect(done.record?.values).toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'duplicate hospital' });
    const status = (await api.history(rep, 'lead', lead.id)).changes.filter((c: any) => c.field === 'status');
    expect(status.map((c: any) => [c.to, c.by])).toEqual([['NEW', 'v-sales-gangnam-1'], ['CONTACT_EXCLUDED', 'v-sales-gangnam-1']]);
    await expect(decideApproval(api, head, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_NOT_PENDING' });
    expect((await api.available(rep, 'lead', lead.id)).pending).toBeNull();
  });

  it('a rejection needs a reason, leaves the state and unlocks; a new request can follow; the requester can withdraw', async () => {
    const { api, lead } = await setup();
    const first = (await api.action(rep, 'lead', lead.id, 'exclude', REASON)).approval;
    await expect(decideApproval(api, head, first.requestId, 'reject', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_DECISION_INPUT' });
    await expect(decideApproval(api, head, first.requestId, 'reject', { reason: 'x', extra: 1 })).rejects.toMatchObject({ status: 400, code: 'INVALID_DECISION_INPUT' });
    expect((await decideApproval(api, head, first.requestId, 'reject', { reason: 'still active' })).request.status).toBe('REJECTED');
    expect(await statusOf(api, lead.id)).toBe('NEW');
    expect((await api.update(rep, 'lead', lead.id, { phone: '010' })).values.phone).toBe('010');
    const second = (await api.action(rep, 'lead', lead.id, 'exclude', REASON)).approval;
    await expect(decideApproval(api, head, second.requestId, 'cancel', {})).rejects.toMatchObject({ status: 403, code: 'NOT_REQUESTER' });
    expect((await decideApproval(api, rep, second.requestId, 'cancel', { reason: 'my mistake' })).request).toMatchObject({ status: 'CANCELLED', closedBy: 'V-SALES-GANGNAM-1' });
    await expect(decideApproval(api, head, second.requestId, 'approve', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_NOT_PENDING' });
    expect((await recordApprovals(api, rep, 'lead', lead.id)).items.map(r => r.status)).toEqual(['CANCELLED', 'REJECTED']);
  });

  it('only the approver decides: another user 403 or 404, the requester 403', async () => {
    const { api, lead } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    await expect(decideApproval(api, rep, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'SELF_APPROVAL' });
    await expect(decideApproval(api, div, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'NOT_APPROVER' });
    await expect(decideApproval(api, outsider, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 404, code: 'APPROVAL_NOT_FOUND' });
    await expect(decideApproval(api, head, '999', 'approve', {})).rejects.toMatchObject({ status: 404, code: 'APPROVAL_NOT_FOUND' });
    await expect(decideApproval(api, caller('v-br-gangnam-head', 2, { roles: ['BRANCH_MANAGER'] }), approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 404 });
    expect(await statusOf(api, lead.id)).toBe('NEW');
  });

  it('a head who asks goes to the head above; at the top nobody can approve and nothing is written', async () => {
    const { api, lead } = await setup();
    await api.action(rep, 'lead', lead.id, 'to_first_visit', {});
    const { approval } = await api.action(head, 'lead', lead.id, 'revert_to_new', { reason: 'too early' });
    expect(approval.approver).toBe('V-DIV-CAP-1-HEAD');
    await expect(decideApproval(api, head, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'SELF_APPROVAL' });
    expect((await decideApproval(api, div, approval.requestId, 'approve', {})).record?.values.status).toBe('NEW');
    const mine = await api.create(top, 'lead', { hospital_name: 'Top' });
    await expect(api.action(top, 'lead', mine.id, 'exclude', REASON)).rejects.toMatchObject({ status: 409, code: 'APPROVER_NOT_FOUND' });
    expect((await api.available(top, 'lead', mine.id)).pending).toBeNull();
  });

  it('a sales rep may now ask to revert (owner decision 2); actions without a policy run at once', async () => {
    const { api, lead } = await setup();
    expect((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status).toBe('FIRST_VISIT');
    expect((await api.available(rep, 'lead', lead.id)).approvalActions.sort()).toEqual(['exclude', 'revert_to_new']);
    const { approval } = await api.action(rep, 'lead', lead.id, 'revert_to_new', { reason: 'wrong visit' });
    expect((await decideApproval(api, head, approval.requestId, 'approve', {})).record?.values.status).toBe('NEW');
  });

  it('the last approval checks again: a requester who lost the permission gets 409 and nothing changes', async () => {
    const { api, lead, publish } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    await publish(editJson(readMetadata({ security: true }), 'metadata/security/permission-sets.json', doc => {
      for (const set of doc.items) if (set.key === 'lead_sales') delete set.actions['lead.status.change'];
    }));
    await expect(decideApproval(api, head, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 409, code: 'ACTION_DENIED' });
    expect(await statusOf(api, lead.id)).toBe('NEW');
    expect((await oneApproval(api, head, approval.requestId)).status).toBe('PENDING');
  });

  it('the last approval checks the locked row: a state moved meanwhile is 409 and nothing is written', async () => {
    const { api, lead, db } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    const col = (db.raw.prepare("SELECT physical FROM crm_meta_obj_name WHERE scope = 'crm_obj_lead' AND name_key = 'status'").get() as any).physical;
    db.raw.exec(`UPDATE crm_obj_lead SET [${col}] = 'CONVERTED'`);
    await expect(decideApproval(api, head, approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 409, code: 'ACTION_CONDITION' });
    expect((await oneApproval(api, head, approval.requestId)).status).toBe('PENDING');
    expect((await decideApproval(api, head, approval.requestId, 'reject', { reason: 'moved' })).request.status).toBe('REJECTED');
  });

  it('the boxes and the record panel show only what the caller may read now', async () => {
    const { api, lead } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    const ids = (r: { items: { id: string }[] }) => r.items.map(i => i.id);
    expect(ids(await approvalBox(api, head, { box: 'todo' }))).toEqual([approval.requestId]);
    expect(ids(await approvalBox(api, rep, { box: 'mine' }))).toEqual([approval.requestId]);
    expect(ids(await approvalBox(api, rep, { box: 'todo' }))).toEqual([]);
    expect(ids(await approvalBox(api, outsider, { box: 'todo' }))).toEqual([]);
    expect(ids(await approvalBox(api, rep2, { box: 'mine' }))).toEqual([]);
    await expect(oneApproval(api, outsider, approval.requestId)).rejects.toMatchObject({ status: 404 });
    await expect(recordApprovals(api, outsider, 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
    expect((await oneApproval(api, head, approval.requestId))).toMatchObject({ actionKey: 'exclude', inputs: REASON, requester: 'V-SALES-GANGNAM-1', fromState: 'NEW', toState: 'CONTACT_EXCLUDED' });
    await expect(approvalBox(api, rep, { box: 'all' })).rejects.toMatchObject({ status: 400, code: 'BAD_BOX' });
    await expect(approvalBox(api, rep, { status: 'OPEN' })).rejects.toMatchObject({ status: 400, code: 'BAD_STATUS' });
    await expect(approvalBox(api, rep, { limit: '51' })).rejects.toMatchObject({ status: 400, code: 'BAD_PAGE' });
  });
});
