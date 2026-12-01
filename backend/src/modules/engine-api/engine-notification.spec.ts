// In-app notifications (F5-4, docs/framework/design/F5-approval.md) on the SQLite fake, with the repository settings and the
// virtual org chart of company -1: who hears of each event, never the one who acted, one notice per person per event, shown
// only while the reader can read the record, read marks of one's own notifications only, the unread count. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { decideApproval } from './engine-approval-decide';
import { inboxTexts, markAllNotificationsRead, markNotificationRead, myNotifications, unreadCount } from './engine-notifications';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const who = (id: string, role: string) => caller(id, -1, { roles: [role] });
const rep = who('v-sales-gangnam-1', 'SALES_REP'), rep2 = who('v-sales-gangnam-2', 'SALES_REP'), outsider = who('v-sales-jongno-1', 'SALES_REP');
const head = who('v-br-gangnam-head', 'BRANCH_MANAGER');
const REASON = { reason: 'duplicate hospital' };
const EN = { locale: 'en-US' };

async function setup() {
  const f = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
  const lead = await f.api.create(rep, 'lead', { hospital_name: 'F5' });
  return { ...f, api: f.api as any, lead };
}
const events = async (api: any, c: typeof rep) => (await myNotifications(api, c, EN)).items.map(n => n.eventKey);

describe('engine API: in-app notifications (F5-4)', () => {
  it('a request tells the approver; the approval tells the requester once (owner too), never the one who acted', async () => {
    const { api, lead } = await setup();
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    expect(await events(api, rep)).toEqual([]);
    const [asked] = (await myNotifications(api, head, EN)).items;
    expect(asked).toMatchObject({ eventKey: 'APPROVAL_REQUESTED', objectKey: 'lead', recordId: lead.id, requestId: approval.requestId, actor: 'V-SALES-GANGNAM-1', readAt: null });
    expect(asked.text).toContain('V-SALES-GANGNAM-1');
    expect(asked.text).not.toContain('{');
    await decideApproval(api, head, approval.requestId, 'approve', {});
    // The requester owns the lead: APPROVAL_APPROVED reaches them, RECORD_STATE_CHANGED does not come twice.
    expect(await events(api, rep)).toEqual(['APPROVAL_APPROVED']);
    expect(await events(api, head)).toEqual(['APPROVAL_REQUESTED']);
    expect(await events(api, rep2)).toEqual([]);
  });

  it('a rejection tells the requester, a withdrawal the approver of the open step', async () => {
    const { api, lead } = await setup();
    const first = (await api.action(rep, 'lead', lead.id, 'exclude', REASON)).approval;
    await decideApproval(api, head, first.requestId, 'reject', { reason: 'still active' });
    expect(await events(api, rep)).toEqual(['APPROVAL_REJECTED']);
    const second = (await api.action(rep, 'lead', lead.id, 'exclude', REASON)).approval;
    await decideApproval(api, rep, second.requestId, 'cancel', {});
    expect(await events(api, head)).toEqual(['APPROVAL_CANCELLED', 'APPROVAL_REQUESTED', 'APPROVAL_REQUESTED']);
    expect(await events(api, rep)).toEqual(['APPROVAL_REJECTED']);
  });

  it('a direct transition tells the record owner with the state name, in the reader\'s language; not when the owner did it', async () => {
    const { api, lead } = await setup();
    await api.action(rep, 'lead', lead.id, 'to_first_visit', {});
    expect(await events(api, rep)).toEqual([]);
    const other = await api.create(head, 'lead', { hospital_name: 'Owned', owner_name: 'v-sales-gangnam-1' });
    await api.action(head, 'lead', other.id, 'to_first_visit', {});
    const [moved] = (await myNotifications(api, rep, EN)).items;
    expect(moved).toMatchObject({ eventKey: 'RECORD_STATE_CHANGED', recordId: other.id, requestId: null, actor: 'V-BR-GANGNAM-HEAD' });
    const ko = (await myNotifications(api, rep, { locale: 'ko-KR' })).items[0].text;
    expect(ko).not.toBe(moved.text);
    for (const text of [moved.text, ko]) expect(text).not.toContain('FIRST_VISIT');
    expect(moved.text.length).toBeGreaterThan(10);
    expect(moved.text).toContain('First visit');
  });

  it('the state name is left out for a reader who may not read the status field', async () => {
    const { api, publish } = await setup();
    const other = await api.create(head, 'lead', { hospital_name: 'Owned', owner_name: 'v-sales-gangnam-1' });
    await api.action(head, 'lead', other.id, 'to_first_visit', {});
    const before = (await myNotifications(api, rep, EN)).items[0].text;
    await publish(editJson(readMetadata({ security: true }), 'metadata/security/permission-sets.json', doc => {
      for (const set of doc.items) if (set.key === 'lead_sales') set.fields.lead.status = { read: false, edit: false };
    }));
    const after = (await myNotifications(api, rep, EN)).items[0].text;
    expect(after).not.toBe(before);
    expect(after).not.toContain('{state}');
    expect(before).toContain('First visit');
    expect(after).not.toContain('First visit');
  });

  it('a notification is shown only while its reader can read the record: outsiders and those who lost access see nothing', async () => {
    const { api, lead, publish } = await setup();
    // A notice written to someone outside the branch (the write path never does this; the read filter must hold anyway).
    await api.store.transact(new Date(), (tx: any) => tx.notifications.write({ companyId: -1, actor: 'v-br-gangnam-head' },
      [{ recipient: 'v-sales-jongno-1', eventKey: 'RECORD_STATE_CHANGED', objectKey: 'lead', recordTable: 'crm_obj_lead', recordId: Number(lead.id), params: { action: 'to_first_visit' } }]));
    expect((await myNotifications(api, outsider, EN)).items).toEqual([]);
    expect(await unreadCount(api, outsider)).toEqual({ count: 0, more: false });
    const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    await decideApproval(api, head, approval.requestId, 'reject', { reason: 'no' });
    expect(await unreadCount(api, rep)).toEqual({ count: 1, more: false });
    await publish(editJson(readMetadata({ security: true }), 'metadata/security/permission-sets.json', doc => {
      for (const set of doc.items) if (set.key === 'lead_sales') delete set.objects.lead;
    }));
    expect((await myNotifications(api, rep, EN)).items).toEqual([]);
    expect(await unreadCount(api, rep)).toEqual({ count: 0, more: false });
  });

  it('read marks: one\'s own one by one or all; anyone else\'s is 404; the count follows', async () => {
    const { api, lead } = await setup();
    const a = (await api.action(rep, 'lead', lead.id, 'exclude', REASON)).approval;
    await decideApproval(api, rep, a.requestId, 'cancel', {});
    await api.action(rep, 'lead', lead.id, 'exclude', REASON);
    expect(await unreadCount(api, head)).toEqual({ count: 3, more: false });
    const [first] = (await myNotifications(api, head, EN)).items;
    await expect(markNotificationRead(api, rep, first.id)).rejects.toMatchObject({ status: 404, code: 'NOTIFICATION_NOT_FOUND' });
    await expect(markNotificationRead(api, caller('v-br-gangnam-head', 2, { roles: ['BRANCH_MANAGER'] }), first.id)).rejects.toMatchObject({ status: 404 });
    await expect(markNotificationRead(api, head, 'x')).rejects.toMatchObject({ status: 404 });
    expect(await markNotificationRead(api, head, first.id)).toEqual({ id: first.id, read: true });
    expect(await unreadCount(api, head)).toEqual({ count: 2, more: false });
    expect((await myNotifications(api, head, { ...EN, unread: 'true' })).items.map(n => n.id)).not.toContain(first.id);
    await markAllNotificationsRead(api, head);
    expect(await unreadCount(api, head)).toEqual({ count: 0, more: false });
    expect((await myNotifications(api, head, EN)).items.every(n => n.readAt !== null)).toBe(true);
  });

  it('the unread count stops at 99 and says there are more', async () => {
    const { api, lead } = await setup();
    const list = Array.from({ length: 120 }, () => ({ recipient: 'v-sales-gangnam-1', eventKey: 'APPROVAL_REJECTED', objectKey: 'lead', recordTable: 'crm_obj_lead', recordId: Number(lead.id), params: { action: 'exclude' } }));
    await api.store.transact(new Date(), (tx: any) => tx.notifications.write({ companyId: -1, actor: 'v-br-gangnam-head' }, list));
    expect(await unreadCount(api, rep)).toEqual({ count: 99, more: true });
  });

  it('bad queries are refused; the screen texts come in both languages', async () => {
    const { api } = await setup();
    await expect(myNotifications(api, rep, {})).rejects.toMatchObject({ status: 400, code: 'BAD_LOCALE' });
    await expect(myNotifications(api, rep, { ...EN, unread: 'yes' })).rejects.toMatchObject({ status: 400, code: 'BAD_UNREAD' });
    await expect(myNotifications(api, rep, { ...EN, limit: '51' })).rejects.toMatchObject({ status: 400, code: 'BAD_PAGE' });
    const en = await inboxTexts(api, EN), ko = await inboxTexts(api, { locale: 'ko-KR' });
    expect(Object.keys(en.texts).sort()).toEqual(Object.keys(ko.texts).sort());
    expect(en.texts['engine.notification.approval_requested']).toContain('{actor}');
    expect(Object.keys(en.texts).every(k => k.startsWith('engine.'))).toBe(true);
    expect(en.texts['engine.approval.approve']).toBe('Approve');
    expect(en.objects.lead.label).toBe('Lead');
    expect(Object.keys(en.objects.lead.actions)).toContain('exclude');
    expect(ko.objects.lead.label).not.toBe(en.objects.lead.label);
  });
});
