// The F5 real-database check's flow (scripts/meta-db/run-f5-check.mjs) on the SQLite fake, with the virtual org chart of
// company -1 as the approved chart and the repository settings (lead approval on): a sales rep's exclusion request locks
// the lead, is hidden from an outsider, is rejected, asked again, withdrawn, asked again and approved; a branch head's
// revert goes to the head above; nobody approves their own request; each event notifies and is marked read. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { decideApproval } from './engine-approval-decide';
import { approvalBox, oneApproval } from './engine-approval-read';
import { markAllNotificationsRead, markNotificationRead, myNotifications, unreadCount } from './engine-notifications';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
const rep = who('v-sales-gangnam-1', 'SALES_REP'), outsider = who('v-sales-jongno-1', 'SALES_REP');
const head = who('v-br-gangnam-head', 'BRANCH_MANAGER'), upper = who('v-div-cap-1-head', 'HQ_MANAGER');
const EN = { locale: 'en-US', limit: '50' };

describe('F5 flow on company -1 (synthetic twin of run-f5-check.mjs)', () => {
  it('asks, locks, hides from outsiders, rejects, withdraws, approves as the requester, sends a revert up, notifies and marks read', async () => {
    const { api: engineApi } = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
    const api = engineApi as any;
    // The notifications of one person about the records of this flow, oldest first.
    const heard = async (c: typeof rep, ids: string[]) => (await myNotifications(api, c, EN)).items.filter(n => ids.includes(n.recordId)).reverse();
    const events = async (c: typeof rep, ids: string[]) => (await heard(c, ids)).map(n => n.eventKey);
    const lead = await api.create(rep, 'lead', { hospital_name: 'F5 check', keyman_surname: 'Check' });
    expect(lead.values.status).toBe('NEW');
    expect((await api.available(rep, 'lead', lead.id)).approvalActions).toEqual(['exclude']);

    const first = await api.action(rep, 'lead', lead.id, 'exclude', { reason: 'F5 check exclude' });
    expect(first).toMatchObject({ id: lead.id, created: {}, approval: { status: 'PENDING', approver: 'V-BR-GANGNAM-HEAD' } });
    expect(first.values.status).toBe('NEW');
    await expect(api.update(rep, 'lead', lead.id, { phone: '010' })).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    await expect(api.action(rep, 'lead', lead.id, 'to_first_visit', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    await expect(api.action(rep, 'lead', lead.id, 'exclude', { reason: 'again' })).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
    expect((await api.available(rep, 'lead', lead.id))).toMatchObject({ actions: [], pending: { requestId: first.approval.requestId, isRequester: true, isApprover: false } });

    const ids = (r: { items: { id: string }[] }) => r.items.map(i => i.id);
    for (const box of ['todo', 'mine']) expect(ids(await approvalBox(api, outsider, { box }))).not.toContain(first.approval.requestId);
    await expect(oneApproval(api, outsider, first.approval.requestId)).rejects.toMatchObject({ status: 404, code: 'APPROVAL_NOT_FOUND' });
    await expect(decideApproval(api, outsider, first.approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 404, code: 'APPROVAL_NOT_FOUND' });
    expect(await events(outsider, [lead.id])).toEqual([]);
    const todo = (await approvalBox(api, head, { box: 'todo' })).items.find(i => i.id === first.approval.requestId)!;
    expect(todo).toMatchObject({ requester: 'V-SALES-GANGNAM-1', actionKey: 'exclude', fromState: 'NEW', toState: 'CONTACT_EXCLUDED' });
    // Without a people source (no crm_user) the names are the ids.
    expect([todo.requesterName, todo.steps[0].approverName]).toEqual(['V-SALES-GANGNAM-1', 'V-BR-GANGNAM-HEAD']);
    expect(ids(await approvalBox(api, rep, { box: 'mine' }))).toContain(first.approval.requestId);
    expect(await events(head, [lead.id])).toEqual(['APPROVAL_REQUESTED']);

    await expect(decideApproval(api, rep, first.approval.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'SELF_APPROVAL' });
    await expect(decideApproval(api, head, first.approval.requestId, 'reject', { reason: ' ' })).rejects.toMatchObject({ status: 400, code: 'INVALID_DECISION_INPUT' });
    expect((await decideApproval(api, head, first.approval.requestId, 'reject', { reason: 'F5 check reject' })).request).toMatchObject({ status: 'REJECTED', closedBy: 'V-BR-GANGNAM-HEAD' });
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    expect((await api.update(rep, 'lead', lead.id, { phone: '010' })).values.phone).toBe('010');
    expect(await events(rep, [lead.id])).toEqual(['APPROVAL_REJECTED']);

    const second = (await api.action(rep, 'lead', lead.id, 'exclude', { reason: 'F5 check exclude' })).approval;
    expect((await decideApproval(api, rep, second.requestId, 'cancel', { reason: 'F5 check withdraw' })).request.status).toBe('CANCELLED');
    await expect(decideApproval(api, head, second.requestId, 'approve', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_NOT_PENDING' });
    expect(await events(head, [lead.id])).toEqual(['APPROVAL_REQUESTED', 'APPROVAL_REQUESTED', 'APPROVAL_CANCELLED']);

    const third = (await api.action(rep, 'lead', lead.id, 'exclude', { reason: 'F5 check exclude' })).approval;
    const done = await decideApproval(api, head, third.requestId, 'approve', { comment: 'F5 check ok' });
    expect(done.request).toMatchObject({ status: 'APPROVED', steps: [{ status: 'APPROVED', approver: 'V-BR-GANGNAM-HEAD', comment: 'F5 check ok' }] });
    expect(done.record?.values).toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'F5 check exclude' });
    const excluded = (await api.history(rep, 'lead', lead.id)).changes.filter((c: any) => c.field === 'status');
    expect(excluded.map((c: any) => [c.to, c.by])).toEqual([['NEW', 'v-sales-gangnam-1'], ['CONTACT_EXCLUDED', 'v-sales-gangnam-1']]);
    expect(await events(rep, [lead.id])).toEqual(['APPROVAL_REJECTED', 'APPROVAL_APPROVED']);
    expect((await api.available(rep, 'lead', lead.id)).pending).toBeNull();

    const other = await api.create(rep, 'lead', { hospital_name: 'F5 check revert' });
    expect((await api.action(rep, 'lead', other.id, 'to_first_visit', {})).values.status).toBe('FIRST_VISIT');
    const up = (await api.action(head, 'lead', other.id, 'revert_to_new', { reason: 'F5 check revert' })).approval;
    expect(up.approver).toBe('V-DIV-CAP-1-HEAD');
    await expect(decideApproval(api, rep, up.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'NOT_APPROVER' });
    await expect(decideApproval(api, head, up.requestId, 'approve', {})).rejects.toMatchObject({ status: 403, code: 'SELF_APPROVAL' });
    expect(await events(upper, [other.id])).toEqual(['APPROVAL_REQUESTED']);
    expect((await decideApproval(api, upper, up.requestId, 'approve', {})).record?.values).toMatchObject({ status: 'NEW', status_change_reason: 'F5 check revert' });
    const reverted = (await api.history(rep, 'lead', other.id)).changes.filter((c: any) => c.field === 'status');
    expect(reverted.map((c: any) => [c.to, c.by])).toEqual([['NEW', 'v-sales-gangnam-1'], ['FIRST_VISIT', 'v-sales-gangnam-1'], ['NEW', 'v-br-gangnam-head']]);
    expect(await events(head, [other.id])).toEqual(['APPROVAL_APPROVED']);
    expect(await events(rep, [other.id])).toEqual(['RECORD_STATE_CHANGED']);
    expect(await events(outsider, [lead.id, other.id])).toEqual([]);

    const before = await unreadCount(api, rep);
    const [one] = await heard(rep, [lead.id]);
    await expect(markNotificationRead(api, head, one.id)).rejects.toMatchObject({ status: 404, code: 'NOTIFICATION_NOT_FOUND' });
    expect(await markNotificationRead(api, rep, one.id)).toEqual({ id: one.id, read: true });
    expect((await unreadCount(api, rep)).count).toBe(before.count - 1);
    await markAllNotificationsRead(api, rep);
    expect(await unreadCount(api, rep)).toEqual({ count: 0, more: false });
    expect((await heard(rep, [lead.id, other.id])).every(n => n.readAt !== null)).toBe(true);
  });
});
