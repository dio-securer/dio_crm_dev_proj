#!/usr/bin/env node
// F10 real-database check (owner's PC): the lead as the current CRM manual has it (docs/framework/design/F10-lead.md), on
// the real metadata version store and the record tables of the synthetic company -1. The repository metadata is published
// (if it is not already); then through the engine API: the UI model has the stage bar with key fields and guides, four detail
// tabs and the exclusion reason as a choice; the user picker finds the salesperson among the company's users; a new lead is
// owned by the salesperson (a real user row); phone and business number are checked and written in their standard shape;
// a same-name lead gets a duplicate notice; the branch head changes the owner of several leads at once, the salesperson
// may not; the district must lie in the province; the key person's surname is required from the key person meeting on, also when
// the stage action moves the lead; the exclusion reason must be one of the choices (refused before any approval request).
// Needs seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F9. Deletes, at the
// end, the records it created with their change rows. Connection settings come from environment variables only; the
// password is never printed.
//
// Windows PowerShell (as run-f8-check.mjs):  pnpm build; node scripts/meta-db/run-f10-check.mjs
// Result: .guard/real-db/f10-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: 'f10-real-db-check', note: 'F10 check: repository metadata' });
    const { CrmPeople } = dist('database/crm-people.js');
    const { searchUsers } = dist('modules/engine-api/engine-user-check.js');
    const { changeOwners } = dist('modules/engine-api/engine-owner.js');
    const rep = who(people.rep, 'SALES_REP'), head = who(people.head, 'BRANCH_MANAGER');
    const errorsOf = async (work, status, code) => {
      try { await work(); } catch (e) { if (e.status === status && e.code === code) return e.errors ?? []; throw e; }
      throw new Error(`expected ${status} ${code}, but it was accepted`);
    };
    const has = (errors, code, field) => must(errors.some(e => e.code === code && e.field === field), `${code} ${field} in ${JSON.stringify(errors)}`);

    await step('the UI model: stage bar with key fields and guides, four detail tabs, the exclusion reason as a choice', async () => {
      const ui = await api.ui(rep, 'lead', 'ko-KR');
      same(ui.stages?.field, 'status', 'stage field');
      must((ui.stages?.details ?? []).length === 4 && ui.stages.details.every(d => d.keyFields.length > 0 && d.guide), 'four stages with key fields and a guide');
      same(ui.screens.find(s => s.key === 'detail')?.tabs.map(t => t.id), ['basic', 'hospital', 'hira', 'exclusion'], 'detail tabs');
      const reason = ui.actions.find(a => a.key === 'exclude')?.inputs?.find(i => i.key === 'reason');
      same([reason?.type, reason?.required, reason?.options?.map(o => o.code)], ['enum', true, ['NOT_INTERESTED', 'NOT_FIT', 'OTHER']], 'exclusion reason');
      return { fields: ui.fields.length };
    });
    await step('the user picker finds the salesperson among the users of company -1 (names only)', async () => {
      const found = await searchUsers(new CrmPeople(ctx.db), COMPANY, '');
      must(found.items.some(p => p.id.toUpperCase() === String(people.rep).toUpperCase()), 'the salesperson is not among the active users of company -1');
      return { users: found.items.length };
    });
    const lead = await step('a new lead: owned by the salesperson, phone and business number in their standard shape; bad values refused', async () => {
      const bad = await errorsOf(() => api.create(rep, 'lead', { hospital_name: `F10 check ${started}`, phone: '010', business_no: '123-45-67890', keyman_email: 'nope' }), 400, 'INVALID_RECORD');
      for (const f of ['phone', 'business_no', 'keyman_email']) has(bad, 'BAD_FORMAT', f);
      const r = await api.create(rep, 'lead', { hospital_name: `F10 check ${started}`, phone: '01012345678', business_no: '1234567891', sido: '11', sigungu: '11680', keyman_type: 'DOCTOR' });
      created.push(['lead', r.id]);
      same([r.values.owner_name?.toUpperCase(), r.values.phone, r.values.business_no, r.values.status], [String(people.rep).toUpperCase(), '010-1234-5678', '123-45-67891', 'NEW'], 'values');
      return { id: r.id };
    });
    await step('duplicates: a second lead with the same name and phone is written, with a notice', async () => {
      const r = await api.create(rep, 'lead', { hospital_name: `F10 check ${started}`, phone: '010-1234-5678' });
      created.push(['lead', r.id]);
      must((r.duplicates ?? []).some(d => d.key.join() === 'hospital_name,phone' && d.count >= 1), `notice: ${JSON.stringify(r.duplicates)}`);
      return { id: r.id, duplicates: r.duplicates };
    });
    await step('owner change of many leads: the branch head may, the salesperson may not; all or none', async () => {
      const ids = created.map(([, id]) => id);
      same((await api.ui(rep, 'lead', 'en-US')).access.ownerChange, false, 'salesperson');
      await expectCode(() => changeOwners(api, rep, 'lead', { ids, owner: people.head }), 403);
      same(await changeOwners(api, head, 'lead', { ids, owner: people.head }), { changed: ids.length }, 'changed');
      same(await changeOwners(api, head, 'lead', { ids, owner: people.rep }), { changed: ids.length }, 'changed back');
      for (const id of ids) same((await api.get(rep, 'lead', id)).values.owner_name?.toUpperCase(), String(people.rep).toUpperCase(), 'owner');
    });
    await step('the district must lie in the province (PARENT_MISMATCH); a choice outside its list is refused', async () => {
      has(await errorsOf(() => api.update(rep, 'lead', lead.id, { sido: '26' }), 400, 'INVALID_RECORD'), 'PARENT_MISMATCH', 'sigungu');
      has(await errorsOf(() => api.update(rep, 'lead', lead.id, { keyman_type: 'DENTIST' }), 400, 'INVALID_RECORD'), 'BAD_ENUM', 'keyman_type');
      same((await api.get(rep, 'lead', lead.id)).values.sido, '11', 'unchanged');
    });
    await step('key person meeting: refused without the surname (also through the stage action), allowed with it', async () => {
      same((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status, 'FIRST_VISIT', 'first visit');
      has(await errorsOf(() => api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {}), 400, 'RULE_REFUSED'), 'RULE_REQUIRED', 'keyman_surname');
      same((await api.get(rep, 'lead', lead.id)).values.status, 'FIRST_VISIT', 'not moved');
      await api.update(rep, 'lead', lead.id, { keyman_surname: 'F10' });
      same((await api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {})).values.status, 'KEYMAN_MEETING', 'key person meeting');
    });
    await step('exclusion: a reason outside the choices is refused before any approval request', async () => {
      has(await errorsOf(() => api.action(rep, 'lead', lead.id, 'exclude', { reason: 'closed' }), 400, 'INVALID_ACTION_INPUT'), 'BAD_ENUM', 'reason');
      same((await api.get(rep, 'lead', lead.id)).values.status, 'KEYMAN_MEETING', 'unchanged');
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f10-check', 'F10 lead on company -1', { steps, started, cfg: ctx.cfg, reached: 'exclusion: a reason outside the choices' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
