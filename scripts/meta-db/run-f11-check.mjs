#!/usr/bin/env node
// F11 real-database check (owner's PC, F11 design §F11-7): on the real metadata version store and the record tables of the
// synthetic company -1. The repository metadata is published (if it is not already); then through the engine API: a lead
// converted with an existing account and its contact makes no new contact and, on request, no opportunity; a contact of
// another account is refused (NOT_IN_PARENT); an activity is planned from the lead; the record picker finds accounts by name
// within row access; a choice value turned off in the code editor and published is refused for new records while an old
// record still reads it; the version list, the comparison and going back to the version before put the repository metadata
// back. Needs seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F10. Deletes, at
// the end, the records it created with their change rows. Connection settings come from environment variables only; the
// password is never printed.
//
// Windows PowerShell (as run-f10-check.mjs):  pnpm build; node scripts/meta-db/run-f11-check.mjs
// Result: .guard/real-db/f11-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f11-real-db-check';
const ADMIN = { userId: ACTOR, permissions: ['config.edit', 'config.publish.scope'] };
const GROUP = 'lead_lead_source', OFF = 'WEBINAR_ATTEND';
/** The errors of a refusal with this status and code; anything else fails the step. */
async function errorsOf(work, status, code) {
  try { await work(); } catch (e) { if (e.status === status && e.code === code) return e.errors ?? []; throw e; }
  throw new Error(`expected ${status} ${code}, but it was accepted`);
}

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  // A run that stops after the code change was published puts the version before back (the next run would too).
  const undo = {};
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F11 check: repository metadata' });
    const { lookupRecords } = dist('modules/engine-api/engine-lookup.js');
    const { SqlMetaVersionStore } = dist('database/crm-meta-version-store.js');
    const versions = new engine.MetadataVersions(new SqlMetaVersionStore(ctx.db));
    const codes = new engine.CodeAdmin(versions), history = new engine.VersionHistory(versions);
    undo.history = history; undo.versions = versions;
    const rep = who(people.rep, 'SALES_REP'), outsider = who(people.outsider, 'SALES_REP');
    const add = (object, id) => { if (id) created.push([object, id]); return id; };
    const meeting = async name => {
      const lead = await api.create(rep, 'lead', { hospital_name: `${name} ${started}`, keyman_surname: 'F11', lead_source: OFF });
      add('lead', lead.id);
      for (const key of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, key, {});
      return lead.id;
    };

    const parts = await step('an account of the salesperson with one contact, and another account with its own contact', async () => {
      const acc = add('account', (await api.create(rep, 'account', { name: `F11 check ${started}` })).id);
      const kim = add('contact', (await api.create(rep, 'contact', { account: acc, surname: 'F11 Kim' })).id);
      const other = add('account', (await api.create(rep, 'account', { name: `F11 other ${started}` })).id);
      const lee = add('contact', (await api.create(rep, 'contact', { account: other, surname: 'F11 Lee' })).id);
      return { acc, kim, other, lee };
    });
    const lead = await step('conversion with the existing account and its contact, without an opportunity: nothing new is made', async () => {
      const id = await meeting('F11 convert');
      const r = await api.action(rep, 'lead', id, 'convert', { existing_account: parts.acc, existing_contact: parts.kim, skip_opportunity: true });
      same([r.created.account, r.created.contact, r.created.opportunity], [null, null, null], 'created');
      same([r.values.status, r.values.converted_account, r.values.converted_contact], ['CONVERTED', parts.acc, parts.kim], 'lead');
      same((await api.list(rep, 'contact', { 'ref.account': parts.acc })).items.map(c => c.id), [parts.kim], 'contacts of the account');
      return id;
    });
    await step('conversion with a contact of another account is refused (NOT_IN_PARENT); the lead stays', async () => {
      const id = await meeting('F11 refuse');
      const errors = await errorsOf(() => api.action(rep, 'lead', id, 'convert', { existing_account: parts.acc, existing_contact: parts.lee }), 400, 'INVALID_ACTION_INPUT');
      must(errors.some(x => x.code === 'NOT_IN_PARENT' && x.field === 'existing_contact'), `errors: ${JSON.stringify(errors)}`);
      same((await api.get(rep, 'lead', id)).values.status, 'KEYMAN_MEETING', 'status');
    });
    await step('planning an activity from the converted lead: a visit of the lead and its account, owned by the salesperson', async () => {
      const r = await api.action(rep, 'lead', lead, 'plan_activity', { subject: 'F11 visit', activity_date: started.slice(0, 10), planned_at: started });
      const id = add('activity', r.created.activity);
      const v = (await api.get(rep, 'activity', id)).values;
      same([v.lead, v.account, v.activity_type, v.owner_name?.toUpperCase()], [lead, parts.acc, 'VISIT', String(people.rep).toUpperCase()], 'activity');
      same((await api.list(rep, 'activity', { view: 'related', 'ref.lead': lead })).items.map(a => a.id), [id], 'related view');
    });
    await step('the record picker finds the account by name within row access; the lead read carries the names', async () => {
      const mine = await lookupRecords(api, rep, 'account', { q: `F11 check ${started}` });
      same(mine.items.map(h => h.id), [parts.acc], 'salesperson');
      same((await lookupRecords(api, outsider, 'account', { q: `F11 check ${started}` })).items, [], 'outsider');
      same((await api.get(rep, 'lead', lead)).labels?.converted_account, { [parts.acc]: `F11 check ${started}` }, 'labels');
    });
    const base = (await versions.published()).id;
    const off = await step(`the code editor turns ${GROUP}.${OFF} off and it is published`, async () => {
      const g = await codes.group(GROUP, ADMIN);
      const values = g.values.map(v => (v.code === OFF ? { ...v, active: false } : v));
      const { id } = await codes.stage({ changes: [{ group: GROUP, values }], baseVersionId: base, note: 'F11 check: code off' }, ADMIN);
      undo.off = id; undo.base = base;
      same((await versions.publish(id, ACTOR)).id, id, 'published');
      return id;
    });
    await step('a new lead with the value turned off is refused; an old lead still reads it', async () => {
      const errors = await errorsOf(() => api.create(rep, 'lead', { hospital_name: `F11 off ${started}`, lead_source: OFF }), 400, 'INVALID_RECORD');
      must(errors.some(x => x.field === 'lead_source'), `errors: ${JSON.stringify(errors)}`);
      same((await api.get(rep, 'lead', lead)).values.lead_source, OFF, 'old lead');
    });
    await step('the version list shows the new version first; the comparison lists the code file only', async () => {
      const page = await history.list(ADMIN, 5);
      same([page.items[0].id, page.publishedId], [off, off], 'list');
      const { files } = await history.compare(ADMIN, base, off);
      same(files.map(f => f.path), [`metadata/codes/${GROUP}.json`], 'changed files');
      must(files[0].lines.some(l => l.op === '-') && files[0].lines.some(l => l.op === '+'), 'line changes');
    });
    await step('going back to the version before publishes a copy of it; the value is offered again', async () => {
      const back = await history.restore(ADMIN, base);
      delete undo.off;
      same([back.status, back.note], ['published', `restore #${base}`], 'restored');
      same((await history.compare(ADMIN, base, back.id)).files, [], 'same files as before');
      const again = await api.create(rep, 'lead', { hospital_name: `F11 back ${started}`, lead_source: OFF });
      add('lead', again.id);
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (undo.off && (await undo.versions.published().catch(() => undefined))?.id === undo.off)
      await step('put back the version before the code change (the run stopped early)', () => undo.history.restore(ADMIN, undo.base)).catch(() => undefined);
    // Children first: activities and leads point at accounts and contacts, contacts at accounts.
    const order = ['activity', 'lead', 'contact', 'account'];
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, [...created].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])));
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f11-check', 'F11 lead conversion, activity, record names, codes and versions on company -1', { steps, started, cfg: ctx.cfg, reached: 'going back to the version before' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
