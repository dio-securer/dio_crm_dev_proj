#!/usr/bin/env node
// F7 real-database check (owner's PC): admin rules on the real metadata version store and record tables of the synthetic
// company -1. The repository's two lead rules refuse what they should through the engine API (a key person mobile
// without a surname; a converted lead's basic details), the rule editor stages an ACTION rule on the published base and
// refuses a loosening one and a non-admin, the published rule turns conversion off (not offered, 409) until the business
// number is filled, and a rollback returns the repository's rules. Needs seed-virtual-erp-org.mjs and an APPROVED org chart
// snapshot (approve-org-chart.mjs), like F3-F5. Deletes, at the end, the records it created with their change rows,
// approval requests and notifications. The published settings end as the repository's. Version rows stay (history).
// Connection settings come from environment variables only (settings.mjs); the password is never printed or stored.
//
// Windows PowerShell:
//   cd D:\Projects\dio_crm_f2check
//   pnpm install --frozen-lockfile; pnpm build
//   $env:CRM_META_DB_SERVER='127.0.0.1'; $env:CRM_META_DB_PORT='1433'; $env:CRM_META_DB_DATABASE='DIO CRM'; $env:CRM_META_DB_USER='sa'
//   $env:CRM_META_DB_PASSWORD=[Environment]::GetEnvironmentVariable('CRM_META_DB_PASSWORD','User')
//   node scripts/meta-db/run-f7-check.mjs
// Result: .guard/real-db/f7-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ADMIN = { userId: 'f7-real-db-check', permissions: ['config.edit', 'config.publish.scope'] };
const OFF = { id: 'f7_needs_business_no', trigger: 'ACTION', condition: { op: 'isEmpty', field: 'business_no' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'lead.rule.f7_needs_business_no' };
const MSG = { 'lead.rule.f7_needs_business_no': { 'ko-KR': 'F7 check (ko)', 'en-US': 'F7 check' } };

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const created = [], ctx = { steps };
  try {
    const { api, people, who, engine } = await openCheck(step, secrets, ctx, { actor: ADMIN.userId, note: 'F7 check: repository metadata' });
    const meta = dist('database/crm-meta-version-store.js');
    const versions = new engine.MetadataVersions(new meta.SqlMetaVersionStore(ctx.db));
    const rules = new engine.RuleAdmin(versions), admin = new engine.AdminVersions(versions);
    const rep = who(people.rep, 'SALES_REP');
    const refused = async (work, code) => { try { await work(); } catch (e) { if (e.code === code) return e; throw e; } throw new Error(`expected ${code}, but it was accepted`); };
    const make = async values => { const r = await api.create(rep, 'lead', values); created.push(['lead', r.id]); return r; };
    const toKeymanMeeting = async id => { for (const k of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', id, k, {}); };

    await step('the published screen model has the repository rules', async () => {
      const ui = await api.ui(rep, 'lead', 'en-US');
      same(ui.rules.map(r => r.id), ['converted_lock', 'keyman_name'], 'rules');
    });
    await step('a key person mobile without a surname is refused (400 RULE_REFUSED keyman_name)', () =>
      expectCode(() => api.create(rep, 'lead', { hospital_name: `F7 check ${started}`, keyman_mobile: '010-0000-0000' }), 400, 'RULE_REFUSED'));
    const lead = await step('with the surname it is created; clearing the surname later is refused', async () => {
      const r = await make({ hospital_name: `F7 check ${started}`, keyman_surname: 'Check', keyman_mobile: '010-0000-0000' });
      await expectCode(() => api.update(rep, 'lead', r.id, { keyman_surname: null }), 400, 'RULE_REFUSED');
      return { id: r.id };
    });
    await step('converted: the basic details are locked (RULE_REFUSED converted_lock), other fields still change', async () => {
      await toKeymanMeeting(lead.id);
      const r = await api.action(rep, 'lead', lead.id, 'convert', {});
      for (const s of ['account', 'contact', 'opportunity']) if (r.created[s]) created.push([s, r.created[s]]);
      same(r.values.status, 'CONVERTED', 'status');
      await expectCode(() => api.update(rep, 'lead', lead.id, { phone: '02-0000-0000' }), 400, 'RULE_REFUSED');
      same((await api.update(rep, 'lead', lead.id, { sido: '11' })).values.sido, '11', 'sido'); // F10: sido is a choice
    });
    const model = await step('the rule editor reads the lead rules (admin); a non-admin is refused', async () => {
      const m = await rules.read('lead', ADMIN, 'ko-KR');
      await refused(() => rules.read('lead', { userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
      return { base: m.publishedVersionId, rules: m.rules };
    });
    await step('a loosening rule is refused by the load checks (E01_RULE_LOOSENS)', async () => {
      const e = await refused(() => rules.stage('lead', { rules: [...model.rules, { ...OFF, effects: [{ target: 'convert', actionEnabled: true }] }], messages: MSG, baseVersionId: model.base }, ADMIN), 'INVALID_METADATA');
      must(e.issues.some(i => i.code === 'E01_RULE_LOOSENS'), 'E01 missing');
    });
    const published = await step('stage an ACTION rule with its message on the base, then publish it', async () => {
      const id = await rules.stage('lead', { rules: [...model.rules, OFF], messages: MSG, baseVersionId: model.base, note: 'F7 check' }, ADMIN);
      same((await versions.version(id)).baseId, model.base, 'base_id');
      same((await rules.changedFiles('lead', id, ADMIN)).map(f => f.path), ['metadata/objects/lead/rules.json', 'metadata/terms/ko-KR/lead.json', 'metadata/terms/en-US/lead.json'], 'files');
      return { id: (await admin.publish(id, ADMIN)).id };
    });
    await step('the rule turns conversion off without a business number: not offered, 409 RULE_ACTION_OFF', async () => {
      const r = await make({ hospital_name: `F7 check off ${started}`, keyman_surname: 'Check' });
      await toKeymanMeeting(r.id);
      const avail = await api.available(rep, 'lead', r.id);
      same([avail.actions.includes('convert'), avail.ruleOff], [false, [{ action: 'convert', rules: [OFF.id] }]], 'available');
      await expectCode(() => api.action(rep, 'lead', r.id, 'convert', {}), 409, 'RULE_ACTION_OFF');
      await api.update(rep, 'lead', r.id, { business_no: '000-00-00000' });
      same((await api.available(rep, 'lead', r.id)).actions.includes('convert'), true, 'offered again');
      return { published: published.id };
    });
    await step('roll back: the repository rules are published again', async () => {
      const v = await admin.rollback(ADMIN);
      same(v.id, model.base, 'restored');
      same((await rules.read('lead', ADMIN)).rules.map(r => r.id), ['converted_lock', 'keyman_name'], 'rules');
    });
  } catch { /* recorded in steps */ } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f7-check', 'F7 admin rules on company -1', { steps, started, cfg: ctx.cfg, reached: 'roll back: the repository rules' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
