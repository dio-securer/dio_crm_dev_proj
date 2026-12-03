#!/usr/bin/env node
// F4 real-database check (owner's PC): the lead workflow through the engine API on the synthetic company -1 (the virtual
// ERP organisation): actions along the transitions, direct state edits and wrong-state actions refused, exclusion with a
// reason, a revert asked by the branch head, the actions available in each state, and the change history. Since F5 the
// exclusion and the revert go through approval (request, then approval): the branch head approves the salesperson's
// exclusion, the head of the unit above approves the branch head's revert, and a salesperson's revert is only a request. Needs seed-virtual-erp-org.mjs first and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3.
// Uses only synthetic actors of company -1 and deletes, at the end, the records it created with their change rows,
// approval requests and steps, and notifications.
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f4-check.mjs
// If the published metadata is older than the repository's, the repository metadata is published first. A publish that
// widens access is acknowledged only for widenings declared word for word in guard-raises.json (P6), as in F2-3.
// Result: .guard/real-db/f4-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, expectCode, finish, openCheck, same, stepper } from './check-common.mjs';

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const created = [], ctx = { steps };
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: 'f4-real-db-check', note: 'F4 check: repository metadata' });
    const { decideApproval } = dist('modules/engine-api/engine-approval-decide.js');
    const rep = who(people.rep, 'SALES_REP'), head = who(people.head, 'BRANCH_MANAGER'), upper = who(people.upper, 'HQ_MANAGER');
    const key = engine.userKey;
    const keys = async (actor, id) => (await api.available(actor, 'lead', id)).actions.sort();
    const state = async id => (await api.get(rep, 'lead', id)).values.status;
    const lead = await step('salesperson creates a lead: it starts in NEW', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F4 check ${started}`, keyman_surname: 'Check' });
      created.push(['lead', r.id]);
      same(r.values.status, 'NEW', 'status');
      return { id: r.id };
    });
    await step('available in NEW: exclude, plan_activity, to_first_visit', async () => same(await keys(rep, lead.id), ['exclude', 'plan_activity', 'to_first_visit'], 'available'));
    await step('a direct status change is refused (400)', () => expectCode(() => api.update(rep, 'lead', lead.id, { status: 'KEYMAN_MEETING' }), 400, 'STATE_CHANGE_NEEDS_ACTION'));
    await step('an action whose condition does not hold is refused (409)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {}), 409, 'ACTION_CONDITION'));
    await step('convert from NEW is refused by the workflow (400)', () => expectCode(() => api.action(rep, 'lead', lead.id, 'convert', {}), 400, 'TRANSITION_NOT_ALLOWED'));
    await step('to_first_visit: NEW -> FIRST_VISIT', async () => same((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status, 'FIRST_VISIT', 'status'));
    await step('the salesperson may not revert: it is only a request (FIRST_VISIT stays), withdrawn here', async () => {
      const r = await api.action(rep, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check' });
      same([r.approval?.status, key(r.approval?.approver ?? ''), r.values.status, await state(lead.id)], ['PENDING', key(people.head), 'FIRST_VISIT', 'FIRST_VISIT'], 'request');
      same((await decideApproval(api, rep, r.approval.requestId, 'cancel', {})).request.status, 'CANCELLED', 'withdrawn');
    });
    await step('available to the branch head in FIRST_VISIT includes revert_to_new', async () => same(await keys(head, lead.id), ['exclude', 'plan_activity', 'revert_to_new', 'to_keyman_meeting'], 'available'));
    await step('the branch head asks to revert; the head above approves: NEW with a reason', async () => {
      const r = await api.action(head, 'lead', lead.id, 'revert_to_new', { reason: 'F4 check revert' });
      same([r.approval?.status, key(r.approval?.approver ?? ''), r.values.status], ['PENDING', key(people.upper), 'FIRST_VISIT'], 'request');
      const d = await decideApproval(api, upper, r.approval.requestId, 'approve', {});
      same([d.record?.values.status, d.record?.values.status_change_reason], ['NEW', 'F4 check revert'], 'status and reason');
    });
    await step('to_first_visit, to_keyman_meeting: NEW -> FIRST_VISIT -> KEYMAN_MEETING', async () => {
      for (const key of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, key, {});
      same(await state(lead.id), 'KEYMAN_MEETING', 'status');
    });
    // Since F5 the salesperson may ask for reverts too (owner decision 2); they go to approval.
    await step('available in KEYMAN_MEETING: convert, exclude, plan_activity, and the reverts to ask for', async () => same(await keys(rep, lead.id), ['convert', 'exclude', 'plan_activity', 'revert_to_first_visit', 'revert_to_new'], 'available'));
    await step('convert: KEYMAN_MEETING -> CONVERTED', async () => {
      const r = await api.action(rep, 'lead', lead.id, 'convert', {});
      for (const s of ['account', 'contact', 'opportunity']) if (r.created[s]) created.push([s, r.created[s]]);
      same(r.values.status, 'CONVERTED', 'status');
    });
    await step('only planning an activity is available on a converted lead (F11-3)', async () => same(await keys(head, lead.id), ['plan_activity'], 'available'));
    const other = await step('a second lead for the exclusion', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F4 check exclude ${started}` });
      created.push(['lead', r.id]);
      return { id: r.id };
    });
    await step('exclude with a blank reason is refused (400)', () => expectCode(() => api.action(rep, 'lead', other.id, 'exclude', { reason: '   ' }), 400, 'INVALID_ACTION_INPUT'));
    await step('exclude with a reason, approved by the branch head: NEW -> CONTACT_EXCLUDED', async () => {
      const r = await api.action(rep, 'lead', other.id, 'exclude', { reason: 'OTHER', detail: 'F4 check exclude' });
      same([r.approval?.status, key(r.approval?.approver ?? ''), r.values.status], ['PENDING', key(people.head), 'NEW'], 'request');
      const d = await decideApproval(api, head, r.approval.requestId, 'approve', {});
      same([d.record?.values.status, d.record?.values.exclusion_reason, d.record?.values.exclusion_detail], ['CONTACT_EXCLUDED', 'OTHER', 'F4 check exclude'], 'status and reason');
    });
    await step('history: every status change with who made it', async () => {
      const status = (await api.history(rep, 'lead', lead.id)).changes.filter(c => c.field === 'status');
      same(status.map(c => c.to), ['NEW', 'FIRST_VISIT', 'NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONVERTED'], 'status history');
      same(status.map(c => c.by), [people.rep, people.rep, people.head, people.rep, people.rep, people.rep], 'changed by');
      const excluded = (await api.history(rep, 'lead', other.id)).changes.filter(c => c.field === 'status').map(c => c.to);
      same(excluded, ['NEW', 'CONTACT_EXCLUDED'], 'exclusion history');
      return { changes: status.length };
    });
  } catch { /* recorded in steps */ } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f4-check', 'F4 lead workflow on company -1', { steps, started, cfg: ctx.cfg, reached: 'history: every status' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
