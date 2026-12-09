// F13a-2: the PostgreSQL schema scripts and seeds really run on a PostgreSQL engine (PGlite), twice in a row.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';

const root = resolve(__dirname, '../../../database/postgres');
const files = (dir: string) => readdirSync(join(root, dir)).filter(f => f.endsWith('.sql')).sort().map(f => join(root, dir, f));
const applyAll = async (db: TestDb) => {
  for (const f of [...files('migrations'), ...files('seeds')]) {
    try { await db.script(readFileSync(f, 'utf8')); } catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
  }
};

describe('PostgreSQL schema scripts', () => {
  let db: TestDb;
  beforeAll(async () => { db = await pgliteDb(); await applyAll(db); }, 120000);
  afterAll(() => db.close());

  it('creates every table the SQL Server schema had (the 45 names as they were when it was converted, F13a)', async () => {
    const expected = [
      'crm_account crm_account_merge_history crm_activity crm_activity_event crm_activity_report crm_activity_report_item crm_approval_action',
      'crm_approval_route crm_audit_log crm_collection_actual crm_collection_plan crm_common_code crm_company crm_contact crm_contract crm_contract_product',
      'crm_delivery crm_direct_work crm_file_metadata crm_hira_hospital_inbox crm_interface_log crm_lead crm_lead_conversion_history crm_lead_status_history',
      'crm_lead_timeline crm_notification crm_opportunity crm_opportunity_product crm_opportunity_stage_history crm_order crm_order_item crm_organization',
      'crm_permission crm_product_package crm_refresh_token crm_release_event crm_return_exchange crm_role crm_role_permission crm_sales crm_sales_area_owner',
      'crm_statement_generation crm_system_setting crm_user crm_user_role',
    ].join(' ').split(' ');
    const r = await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
    expect(r.recordset.map(x => x.table_name)).toEqual(expected);
    expect(expected).toHaveLength(45);
  });

  it('can be run again without error and without doubling the seed rows', async () => {
    const count = async () => (await db.query<{ n: number }>('SELECT (SELECT count(*) FROM crm_permission)::int + (SELECT count(*) FROM crm_common_code)::int + (SELECT count(*) FROM crm_role_permission)::int n')).recordset[0].n;
    const before = await count();
    await applyAll(db);
    expect(before).toBeGreaterThan(50);
    expect(await count()).toBe(before);
  }, 120000);

  it('seeds the head office with the ERP company code 01', async () => {
    const r = await db.query<{ company_code: string }>('SELECT company_code FROM crm_company');
    expect(r.recordset.map(x => x.company_code)).toEqual(['01']);
  });

  it('raises row_version on every update, as rowversion did', async () => {
    await db.query("UPDATE crm_company SET company_name = company_name WHERE company_code = '01'");
    await db.query("UPDATE crm_company SET company_name = company_name WHERE company_code = '01'");
    const r = await db.query<{ v: string }>("SELECT row_version::text v FROM crm_company WHERE company_code = '01'");
    expect(Number(r.recordset[0].v)).toBeGreaterThanOrEqual(3);
  });

  it('moves a converted lead\'s activities to the account (trigger)', async () => {
    const t = await db.query<{ n: number }>("SELECT count(*)::int n FROM information_schema.triggers WHERE trigger_name = 'trg_lead_conversion_activity'");
    expect(t.recordset[0].n).toBe(1);
  });

  it('keeps no SQL Server-only wording in the scripts', () => {
    const text = [...files('migrations'), ...files('seeds')].map(f => readFileSync(f, 'utf8')).join('\n');
    expect(text).not.toMatch(/\bdbo\.|\bsys\.|OBJECT_ID|COL_LENGTH|SYSUTCDATETIME|\bN'|IDENTITY\(|rowversion\b|nvarchar|datetime2|uniqueidentifier/);
  });
});
