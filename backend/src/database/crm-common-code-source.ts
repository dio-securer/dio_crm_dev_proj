// Common codes: an ERP code group as received from the relay DB (crm_erp_row), for an import. Rows the relay no longer holds
// are left out; only the company's own rows (co_cd) are read where the table has one.
import { codeSourceOf } from '@dio-crm/engine';
import type { ErpCodeRow } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { CRM_ERP_ROW_SCHEMA } from './crm-erp-rows';

export async function erpCodeRows(query: MetaQuery, companyCode: string, mainCd: string): Promise<{ source: string; rows: ErpCodeRow[] }> {
  const s = codeSourceOf(mainCd);
  for (const x of CRM_ERP_ROW_SCHEMA) await query(x);
  const res = await query(`SELECT "data"->>@code AS code, MIN("data"->>@name) AS name, MAX("data"->>@use) AS use
    FROM "crm_erp_row" WHERE "interface_key" = @table AND "gone_at" IS NULL
      AND ("data"->>'co_cd' IS NULL OR "data"->>'co_cd' = @company) AND (@main = '' OR "data"->>@mainCol = @main)
    GROUP BY 1 ORDER BY 1`,
  { code: s.code, name: s.name, use: s.use ?? '-', table: s.table, company: companyCode, main: s.main ? mainCd : '', mainCol: s.main ?? '-' });
  const rows = res.recordset.map(r => {
    const raw = r.code == null ? null : String(r.code);
    const subCd = raw && s.prefix ? (raw.startsWith(s.prefix) ? raw.slice(s.prefix.length) : null) : raw;
    return { subCd, name: r.name == null ? null : String(r.name), useYn: r.use == null || String(r.use) !== '0' };
  });
  return { source: s.table, rows };
}
