#!/usr/bin/env node
// F5 real-database check (owner's PC): approval and in-app notifications of lead actions through the engine API on the
// synthetic company -1 (the virtual ERP organisation). A salesperson's exclusion request locks the lead (edit, other
// action and a second request 409); someone outside the branch sees it neither in the approval box nor in notifications;
// the branch head rejects with a reason (state unchanged, lock released), the request is asked again and withdrawn, asked
// again and approved (CONTACT_EXCLUDED, history by the salesperson); a revert the branch head asks goes to the head of the
// unit above; the salesperson cannot approve (403) and nobody approves their own request; every event notifies, and the
// notifications are marked read. Names are shown when crm_user has them, otherwise ids.
// Needs seed-virtual-erp-org.mjs first and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3 and F4.
// Uses only synthetic actors of company -1 and deletes, at the end, only what this run created: the records, their
// approval requests and steps, their notifications and their change rows.
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f5-check.mjs
// If the published metadata is older than the repository's, the repository metadata is published first (P6 widenings
// only as declared in guard-raises.json). Result: .guard/real-db/f5-check-<time>.json (kind REAL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const created = [], ctx = { steps };
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: 'f5-real-db-check', note: 'F5 check: repository metadata' });
    const { decideApproval } = dist('modules/engine-api/engine-approval-decide.js');
    const { approvalBox, oneApproval } = dist('modules/engine-api/engine-approval-read.js');
    const notes = dist('modules/engine-api/engine-notifications.js');
    const key = engine.userKey;
    const rep = who(people.rep, 'SALES_REP'), head = who(people.head, 'BRANCH_MANAGER'), outsider = who(people.outsider, 'SALES_REP'), upper = who(people.upper, 'HQ_MANAGER');
    const EN = { locale: 'en-US', limit: '50' };
    // The notifications of one person about the records of this run, oldest first (others they may have are left alone).
    const heard = async (c, ids) => (await notes.myNotifications(api, c, EN)).items.filter(n => ids.includes(n.recordId)).reverse();
    const events = async (c, ids) => (await heard(c, ids)).map(n => n.eventKey);
    const statusBy = async id => (await api.history(rep, 'lead', id)).changes.filter(c => c.field === 'status').map(c => [c.to, key(c.by)]);
    const ask = async (actor, id, action, reason) => {
      // F10: the exclusion reason is a choice; the text goes to the detail.
      const r = await api.action(actor, 'lead', id, action, action === 'exclude' ? { reason: 'OTHER', detail: reason } : { reason });
      must(r.approval?.status === 'PENDING', `no pending approval: ${JSON.stringify(r.approval ?? null)}`);
      return r;
    };
    const lead = await step('salesperson creates a lead: NEW, exclude goes to approval', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F5 check ${started}`, keyman_surname: 'Check' });
      created.push(['lead', r.id]);
      same(r.values.status, 'NEW', 'status');
      same((await api.available(rep, 'lead', r.id)).approvalActions, ['exclude'], 'approval actions');
      return { id: r.id };
    });
    const first = await step('salesperson asks to exclude: the branch head is the approver, the lead stays NEW', async () => {
      const r = await ask(rep, lead.id, 'exclude', 'F5 check exclude');
      same([key(r.approval.approver), r.values.status], [key(people.head), 'NEW'], 'approver and status');
      return { requestId: r.approval.requestId };
    });
    await step('the lead is locked: edit 409, another action 409, a second request 409', async () => {
      await expectCode(() => api.update(rep, 'lead', lead.id, { phone: '010-0000-0005' }), 409, 'APPROVAL_PENDING'); // F10: a well-formed phone
      await expectCode(() => api.action(rep, 'lead', lead.id, 'to_first_visit', {}), 409, 'APPROVAL_PENDING');
      await expectCode(() => api.action(rep, 'lead', lead.id, 'exclude', { reason: 'OTHER', detail: 'again' }), 409, 'APPROVAL_PENDING');
      const a = await api.available(rep, 'lead', lead.id);
      same([a.actions, a.pending?.requestId, a.pending?.isRequester, a.pending?.isApprover], [[], first.requestId, true, false], 'available while locked');
    });
    await step('the outsider sees the request neither in the approval box nor in notifications', async () => {
      for (const box of ['todo', 'mine']) must(!(await approvalBox(api, outsider, { box })).items.some(i => i.id === first.requestId), `the outsider's ${box} box shows it`);
      await expectCode(() => oneApproval(api, outsider, first.requestId), 404, 'APPROVAL_NOT_FOUND');
      await expectCode(() => decideApproval(api, outsider, first.requestId, 'approve', {}), 404, 'APPROVAL_NOT_FOUND');
      same(await events(outsider, [lead.id]), [], 'outsider notifications');
    });
    await step('the branch head has it to do, with names (or ids), and was notified; the salesperson has it as theirs', async () => {
      const item = (await approvalBox(api, head, { box: 'todo' })).items.find(i => i.id === first.requestId);
      must(item, 'not in the branch head\'s box');
      same([item.actionKey, item.fromState, item.toState, key(item.requester)], ['exclude', 'NEW', 'CONTACT_EXCLUDED', key(people.rep)], 'request');
      const names = [item.requesterName, item.steps[0]?.approverName];
      must(names.every(n => typeof n === 'string' && n.trim()), 'a name is empty');
      must((await approvalBox(api, rep, { box: 'mine' })).items.some(i => i.id === first.requestId), 'not in the salesperson\'s box');
      same(await events(head, [lead.id]), ['APPROVAL_REQUESTED'], 'branch head notifications');
      return { names: names.map((n, i) => (key(n) === key([item.requester, item.steps[0].approver][i]) ? 'id' : 'name')) };
    });
    await step('the salesperson cannot approve their own request (403)', () => expectCode(() => decideApproval(api, rep, first.requestId, 'approve', {}), 403, 'SELF_APPROVAL'));
    await step('a rejection without a reason is refused (400)', () => expectCode(() => decideApproval(api, head, first.requestId, 'reject', { reason: ' ' }), 400, 'INVALID_DECISION_INPUT'));
    await step('the branch head rejects with a reason: state unchanged, lock released, the salesperson notified', async () => {
      const d = await decideApproval(api, head, first.requestId, 'reject', { reason: 'F5 check reject' });
      same([d.request.status, key(d.request.closedBy)], ['REJECTED', key(people.head)], 'request');
      same((await api.get(rep, 'lead', lead.id)).values.status, 'NEW', 'status');
      same((await api.update(rep, 'lead', lead.id, { phone: '010-0000-0005' })).values.phone, '010-0000-0005', 'edit after the rejection');
      same(await events(rep, [lead.id]), ['APPROVAL_REJECTED'], 'salesperson notifications');
    });
    await step('asked again and withdrawn by the salesperson: the branch head is notified, a late approval is 409', async () => {
      const r = await ask(rep, lead.id, 'exclude', 'F5 check exclude');
      same((await decideApproval(api, rep, r.approval.requestId, 'cancel', { reason: 'F5 check withdraw' })).request.status, 'CANCELLED', 'status');
      await expectCode(() => decideApproval(api, head, r.approval.requestId, 'approve', {}), 409, 'APPROVAL_NOT_PENDING');
      same(await events(head, [lead.id]), ['APPROVAL_REQUESTED', 'APPROVAL_REQUESTED', 'APPROVAL_CANCELLED'], 'branch head notifications');
    });
    await step('asked again, the branch head approves: CONTACT_EXCLUDED, history by the salesperson, salesperson notified', async () => {
      const r = await ask(rep, lead.id, 'exclude', 'F5 check exclude');
      const d = await decideApproval(api, head, r.approval.requestId, 'approve', { comment: 'F5 check ok' });
      same([d.request.status, d.record?.values.status, d.record?.values.exclusion_reason, d.record?.values.exclusion_detail], ['APPROVED', 'CONTACT_EXCLUDED', 'OTHER', 'F5 check exclude'], 'approval');
      same(await statusBy(lead.id), [['NEW', key(people.rep)], ['CONTACT_EXCLUDED', key(people.rep)]], 'status history');
      same(await events(rep, [lead.id]), ['APPROVAL_REJECTED', 'APPROVAL_APPROVED'], 'salesperson notifications');
      same((await api.available(rep, 'lead', lead.id)).pending, null, 'pending');
    });
    const other = await step('a second lead in FIRST_VISIT (moving forward needs no approval)', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F5 check revert ${started}` });
      created.push(['lead', r.id]);
      same((await api.action(rep, 'lead', r.id, 'to_first_visit', {})).values.status, 'FIRST_VISIT', 'status');
      return { id: r.id };
    });
    const up = await step('the branch head asks to revert: the head of the unit above decides and is notified', async () => {
      const r = await ask(head, other.id, 'revert_to_new', 'F5 check revert');
      same(key(r.approval.approver), key(people.upper), 'approver');
      same(await events(upper, [other.id]), ['APPROVAL_REQUESTED'], 'upper head notifications');
      return { requestId: r.approval.requestId };
    });
    await step('the salesperson cannot approve it (403), nor the branch head their own (403)', async () => {
      await expectCode(() => decideApproval(api, rep, up.requestId, 'approve', {}), 403, 'NOT_APPROVER');
      await expectCode(() => decideApproval(api, head, up.requestId, 'approve', {}), 403, 'SELF_APPROVAL');
    });
    await step('the upper head approves: NEW, history by the branch head; the head and the lead owner notified', async () => {
      const d = await decideApproval(api, upper, up.requestId, 'approve', {});
      same([d.record?.values.status, d.record?.values.status_change_reason], ['NEW', 'F5 check revert'], 'status and reason');
      same(await statusBy(other.id), [['NEW', key(people.rep)], ['FIRST_VISIT', key(people.rep)], ['NEW', key(people.head)]], 'status history');
      same(await events(head, [other.id]), ['APPROVAL_APPROVED'], 'branch head notifications');
      same(await events(rep, [other.id]), ['RECORD_STATE_CHANGED'], 'owner notifications');
      same(await events(outsider, [lead.id, other.id]), [], 'outsider notifications');
    });
    await step('notifications are marked read: someone else\'s is 404, one by one, then all', async () => {
      const before = await notes.unreadCount(api, rep);
      const [one] = await heard(rep, [lead.id]);
      await expectCode(() => notes.markNotificationRead(api, head, one.id), 404, 'NOTIFICATION_NOT_FOUND');
      same(await notes.markNotificationRead(api, rep, one.id), { id: one.id, read: true }, 'read');
      if (!before.more) same((await notes.unreadCount(api, rep)).count, before.count - 1, 'unread after one');
      await notes.markAllNotificationsRead(api, rep);
      same(await notes.unreadCount(api, rep), { count: 0, more: false }, 'unread after all');
      must((await heard(rep, [lead.id, other.id])).every(n => n.readAt !== null), 'a notification is still unread');
    });
  } catch { /* recorded in steps */ } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f5-check', 'F5 approval and notifications on company -1', { steps, started, cfg: ctx.cfg, reached: 'notifications are marked read' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
