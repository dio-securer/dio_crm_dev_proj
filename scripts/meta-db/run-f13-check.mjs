#!/usr/bin/env node
// F13 real-database check (owner's PC, F13 definition §F13-5): on the real metadata version store and the record tables of
// the synthetic company -1. No company, user or role row is made: a second company is only a caller in memory (company -1
// with another company code), so every company row in the database stays as it is. The repository metadata is published
// (if it is not already); then: the menu lookup table carries company codes (company_ids renamed); the login query's join
// to crm_company works; the published features name erp_integration by company code; the account and lead screens of the
// head office (company code 01) keep the domestic fields and those of another code do not; a lead is created by both without the
// domestic fields; the ERP switch for company -1 is read the way the direct-work send reads it. Deletes, at the end, the
// records it created with their change rows. Connection settings come from environment variables only; the password is
// never printed. Needs seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F12.
//
// Windows PowerShell (as run-f11-check.mjs):  pnpm build; node scripts/meta-db/run-f13-check.mjs
// Result: .guard/real-db/f13-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f13-real-db-check';
const HQ = '01', ABROAD = 'F13CHECK';
const DOMESTIC = {
  account: ['exclude_from_hira_sync', 'institution_code', 'sido', 'sigungu'],
  lead: ['hira_sync_exclude_yn', 'sido', 'sigungu', 'eupmyeondong'],
};

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F13 check: repository metadata' });
    const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
    const { companyCodeOf, companyFeatureOn, ERP_INTEGRATION } = dist('modules/engine-api/company-features.js');
    const as = code => ({ ...who(people.rep, 'SALES_REP'), companyCode: code });
    const query = (text, params = {}) => ctx.db.transaction(q => q(text, params));

    await step('the menu lookup table has company_codes and no company_ids', async () => {
      const r = await query("SELECT (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'crm_meta_menu' AND column_name = 'company_codes') codes, (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'crm_meta_menu' AND column_name = 'company_ids') ids");
      same([r.recordset[0].codes !== null, r.recordset[0].ids], [true, null], 'columns');
    });
    const code = await step('the login join reads the company code of company -1 (crm_company.company_code)', async () => {
      await query('SELECT u.user_id, c.company_code FROM crm_user u LEFT JOIN crm_company c ON c.company_id=u.company_id LIMIT 1');
      return { code: (await ctx.db.transaction(q => companyCodeOf(q, COMPANY))) ?? null };
    });
    await step('the published features turn erp_integration on for the head office (01) only', async () => {
      const model = (await new PublishedModels(sqlPublishedPorts(ctx.db)).current()).model;
      same(model.bundle.features.items.find(f => f.key === ERP_INTEGRATION)?.companyCodes, [HQ], 'erp_integration');
    });
    await step('the direct-work ERP send of company -1 follows its company code', async () => {
      const source = { model: async () => ({ bundle: (await new PublishedModels(sqlPublishedPorts(ctx.db)).current()).model.bundle }) };
      const on = await ctx.db.transaction(q => companyFeatureOn(source, q, COMPANY, ERP_INTEGRATION));
      same(on, code.code === HQ, `ERP send for company code ${code.code}`);
      return { code: code.code, erpSend: on };
    });
    for (const [object, keys] of Object.entries(DOMESTIC)) {
      await step(`${object}: the head office (01) sees the domestic fields, another company code does not`, async () => {
        const fieldsOf = async c => new Set((await api.ui(as(c), object, 'ko-KR')).fields.map(f => f.key));
        const hq = await fieldsOf(HQ), abroad = await fieldsOf(ABROAD);
        same(keys.map(k => [hq.has(k), abroad.has(k)]), keys.map(() => [true, false]), 'fields');
      });
    }
    await step('a lead is created by both company codes without the domestic fields', async () => {
      for (const c of [HQ, ABROAD]) {
        const lead = await api.create(as(c), 'lead', { hospital_name: `F13 ${c} ${started}` });
        created.push(['lead', lead.id]);
        must((await api.get(as(c), 'lead', lead.id)).values.sido === null, `${c}: sido`);
      }
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created);
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
  }
  finish('f13-check', 'F13 company codes, ERP switch and fields by company on company -1', { steps, started, cfg: ctx.cfg, reached: 'a lead is created by both' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
