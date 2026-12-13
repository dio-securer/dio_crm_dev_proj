// F17-3: the amounts a sales target is measured against, per owner, for one period. Three sources (settings.json
// `target_actual_basis` picks one per company): the ERP sales copy (SDD100_CRM in crm_erp_row, the ERP's sales without
// VAT, sal_amt), whose owner is the owner of the account with that ERP customer code today; or the engine orders (order
// date, item total) or approved engine contracts (contract date, amount), whose owner is the record's owner.
import type { OwnerAmount } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { ObjectShape, columnFor, quote, tableOf } from './crm-obj-names';
import { dateParam } from './sql-params';

export const SDD100 = 'SDD100_CRM';
/** Made by the ERP worker with the copy (crm-erp-rows.ts), like the return slips' index. */
export const CRM_ERP_SALES_INDEX = `CREATE INDEX IF NOT EXISTS "ix_crm_erp_row_sdd100_date" ON "crm_erp_row" ((data->>'co_cd'), (LEFT(data->>'sal_dt', 10)))
  WHERE "interface_key" = 'SDD100_CRM'`;
const NUM = (col: string) => `CASE WHEN data->>'${col}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN CAST(data->>'${col}' AS NUMERIC) ELSE 0 END`;
const column = (shape: ObjectShape, key: string) => {
  const f = shape.fields.find(x => x.key === key);
  if (!f) throw new Error(`CRM_TARGET_UNKNOWN_FIELD ${shape.key}.${key}`);
  return quote(columnFor(shape, f));
};
const rowsOf = (recordset: Record<string, unknown>[]): OwnerAmount[] =>
  recordset.map(r => ({ owner: r.owner === null || r.owner === undefined || r.owner === '' ? null : String(r.owner), amount: Number(r.amount ?? 0) }));

export interface Period { from: string; to: string }

/** ERP sales of the company code in the period, per owner of the matching account (null: no account, or no owner). */
export async function erpSalesByOwner(query: MetaQuery, account: ObjectShape, companyId: number, companyCode: string, p: Period): Promise<{ rows: OwnerAmount[]; asOf: string | null }> {
  if ((await query(`SELECT to_regclass('crm_erp_row') IS NOT NULL AS ok`)).recordset[0]?.ok !== true) return { rows: [], asOf: null };
  const owner = column(account, 'owner_name'), code = column(account, 'erp_code');
  const sales = await query(`SELECT a.owner AS owner, SUM(x.amount) AS amount FROM (
      SELECT data->>'cust_cd' AS cust, SUM(${NUM('sal_amt')}) AS amount FROM "crm_erp_row"
      WHERE "interface_key" = '${SDD100}' AND "gone_at" IS NULL AND COALESCE("flag", '') <> 'D' AND data->>'co_cd' = @co
        AND LEFT(data->>'sal_dt', 10) >= @from AND LEFT(data->>'sal_dt', 10) <= @to
      GROUP BY data->>'cust_cd') x
    LEFT JOIN LATERAL (SELECT ${owner} AS owner FROM ${quote(tableOf(account))} WHERE "company_id" = @company AND ${code} = x.cust ORDER BY "id" LIMIT 1) a ON TRUE
    GROUP BY a.owner`, { co: companyCode, company: companyId, from: p.from, to: p.to });
  const [seen] = (await query(`SELECT MAX("seen_at") AS at FROM "crm_erp_row" WHERE "interface_key" = '${SDD100}'`)).recordset;
  const at = seen?.at ? new Date(seen.at as string).toISOString() : null;
  return { rows: rowsOf(sales.recordset), asOf: at };
}

/** The sum of `amountField` of the object's rows whose `dateField` is in the period (and `only` holds), per owner. */
export async function recordsByOwner(query: MetaQuery, shape: ObjectShape, companyId: number, p: Period,
  fields: { date: string; amount: string; owner: string; only?: { field: string; value: string } }): Promise<OwnerAmount[]> {
  const date = column(shape, fields.date), amount = column(shape, fields.amount), owner = column(shape, fields.owner);
  const only = fields.only ? ` AND ${column(shape, fields.only.field)} = @only` : '';
  const r = await query(`SELECT ${owner} AS owner, SUM(COALESCE(${amount}, 0)) AS amount FROM ${quote(tableOf(shape))}
    WHERE "company_id" = @company AND ${date} >= @from AND ${date} <= @to${only} GROUP BY ${owner}`,
  { company: companyId, from: dateParam(p.from), to: dateParam(p.to), ...(fields.only ? { only: fields.only.value } : {}) });
  return rowsOf(r.recordset);
}
