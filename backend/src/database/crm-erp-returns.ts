// F15-6: the ERP's return slips (LEM300_CRM rows in the CRM copy, crm_erp_row, F13b-3) of one customer, read-only.
// A slip is the rows of one mov_no; only rows with a return kind (rtn_bc) count until dio confirms every LEM300 row is
// a return. Numbers stay text in the copy; sums are made here and answered as text, so nothing is rounded.
import type { MetaQuery } from './crm-meta-version-store';

export const LEM300 = 'LEM300_CRM';
export const ERP_RETURNS_LIMIT = 200;
/** Made by the ERP worker with the copy (crm-erp-rows.ts); a reader never builds an index inside a request. */
export const CRM_ERP_RETURN_INDEX = `CREATE INDEX IF NOT EXISTS "ix_crm_erp_row_lem300_cust" ON "crm_erp_row" ((data->>'co_cd'), (data->>'cust_cd'), (data->>'mov_no'))
  WHERE "interface_key" = 'LEM300_CRM'`;

export interface ErpReturnSlip { movNo: string; outDate: string | null; kindCode: string | null; kindName: string | null; payName: string | null;
  currency: string | null; lines: number; quantity: string; amount: string }
export interface ErpReturnLine { seq: number; itemCode: string | null; model: string | null; itemName: string | null; spec: string | null;
  quantity: string | null; unitPrice: string | null; amount: string | null; contractNo: string | null }

const NUM = (col: string) => `CASE WHEN data->>'${col}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN CAST(data->>'${col}' AS NUMERIC) ELSE 0 END`;
const LIVE = `"interface_key" = '${LEM300}' AND "gone_at" IS NULL AND COALESCE("flag", '') <> 'D'
  AND data->>'co_cd' = @co AND data->>'cust_cd' = @cust AND COALESCE(data->>'rtn_bc', '') <> ''`;
const text = (v: unknown) => (v === null || v === undefined ? null : String(v));
/** NUMERIC as text without the trailing zeros of decimal(18,6). */
const plain = (v: unknown) => { const s = String(v ?? '0'); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };

export class ErpReturns {
  /** False before the ERP worker ever ran (no copy table): the list is empty, not an error. */
  private async ready(query: MetaQuery): Promise<boolean> {
    return (await query(`SELECT to_regclass('crm_erp_row') IS NOT NULL AS ok`)).recordset[0]?.ok === true;
  }

  async slips(query: MetaQuery, co: string, cust: string, limit = ERP_RETURNS_LIMIT): Promise<ErpReturnSlip[]> {
    if (!(await this.ready(query))) return [];
    const rows = (await query(`SELECT data->>'mov_no' AS mov_no, MIN(data->>'out_dt') AS out_dt, MAX(data->>'rtn_bc') AS rtn_bc, MAX(data->>'rtn_bc_nm') AS rtn_nm,
      MAX(data->>'rtn_pay_bc_nm') AS pay_nm, MAX(data->>'cury_bc') AS cury, COUNT(*) AS lines, SUM(${NUM('mov_qty')}) AS qty, SUM(${NUM('mov_amt')}) AS amt
      FROM "crm_erp_row" WHERE ${LIVE} GROUP BY data->>'mov_no' ORDER BY MIN(data->>'out_dt') DESC NULLS LAST, data->>'mov_no' DESC LIMIT @limit`,
    { co, cust, limit })).recordset;
    return rows.map(r => ({ movNo: String(r.mov_no), outDate: text(r.out_dt)?.slice(0, 10) ?? null, kindCode: text(r.rtn_bc), kindName: text(r.rtn_nm),
      payName: text(r.pay_nm), currency: text(r.cury), lines: Number(r.lines), quantity: plain(r.qty), amount: plain(r.amt) }));
  }

  async lines(query: MetaQuery, co: string, cust: string, movNo: string): Promise<ErpReturnLine[]> {
    if (!(await this.ready(query))) return [];
    const rows = (await query(`SELECT data FROM "crm_erp_row" WHERE ${LIVE} AND data->>'mov_no' = @mov ORDER BY CAST(NULLIF(data->>'mov_sq', '') AS INTEGER)`,
      { co, cust, mov: movNo })).recordset;
    return rows.map(r => {
      const d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as Record<string, string | null>;
      return { seq: Number(d.mov_sq), itemCode: d.itm_cd ?? null, model: d.model_cd ?? null, itemName: d.itm_nm ?? null, spec: d.spec ?? null,
        quantity: d.mov_qty == null ? null : plain(d.mov_qty), unitPrice: d.up == null ? null : plain(d.up), amount: d.mov_amt == null ? null : plain(d.mov_amt),
        contractNo: d.cont_no ?? null };
    });
  }
}
