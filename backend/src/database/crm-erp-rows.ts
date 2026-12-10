// F13b-3: the CRM copy of the relay rows (ERP -> CRM), in the ERP's own shape: one row a relay row, its columns as text
// in `data` (the relay query writes decimals, dates and times as text, so nothing is rounded), the ERP stamp (itrg_cdt)
// and the ERP flag (intg_com: NULL new, '1' sent, 'D' deleted in ERP). Business screens read from here in later steps.
import type { MetaQuery } from './crm-meta-version-store';

export const CRM_ERP_ROW_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS "crm_erp_row" ("interface_key" VARCHAR(64) NOT NULL, "row_key" VARCHAR(400) NOT NULL, "data" JSONB NOT NULL,
    "stamp" CHAR(23) NULL, "flag" VARCHAR(8) NULL, "seen_at" TIMESTAMPTZ NOT NULL DEFAULT now(), "changed_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "pk_crm_erp_row" PRIMARY KEY ("interface_key", "row_key"))`,
  `CREATE INDEX IF NOT EXISTS "ix_crm_erp_row_stamp" ON "crm_erp_row" ("interface_key", "stamp")`,
];
const KEY = /^[A-Z][A-Z0-9_]{0,63}$/;

export interface ErpRow { key: string; data: Record<string, string | null>; stamp: string | null; flag: string | null }

export class ErpRowStore {
  private async ensure(query: MetaQuery) { for (const s of CRM_ERP_ROW_SCHEMA) await query(s); }

  /** Inserts or updates the rows; returns how many were new or changed. */
  async upsert(query: MetaQuery, iface: string, rows: ErpRow[]): Promise<number> {
    if (!KEY.test(iface)) throw new Error('an interface key is a relay table name');
    await this.ensure(query);
    let written = 0;
    for (const r of rows) {
      const res = await query(`INSERT INTO "crm_erp_row" ("interface_key", "row_key", "data", "stamp", "flag") VALUES (@iface, @key, CAST(@data AS jsonb), @stamp, @flag)
        ON CONFLICT ("interface_key", "row_key") DO UPDATE SET "data" = EXCLUDED."data", "stamp" = EXCLUDED."stamp", "flag" = EXCLUDED."flag",
          "seen_at" = now(), "changed_at" = now()
        WHERE "crm_erp_row"."data" IS DISTINCT FROM EXCLUDED."data" OR "crm_erp_row"."flag" IS DISTINCT FROM EXCLUDED."flag"
        RETURNING "row_key"`, { iface, key: r.key, data: JSON.stringify(r.data), stamp: r.stamp, flag: r.flag });
      written += res.recordset.length;
    }
    return written;
  }
  async get(query: MetaQuery, iface: string, key: string): Promise<ErpRow | undefined> {
    await this.ensure(query);
    const [r] = (await query(`SELECT * FROM "crm_erp_row" WHERE "interface_key" = @iface AND "row_key" = @key`, { iface, key })).recordset;
    if (!r) return undefined;
    const data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    return { key: String(r.row_key), data: data as ErpRow['data'], stamp: r.stamp == null ? null : String(r.stamp), flag: r.flag == null ? null : String(r.flag) };
  }
  async count(query: MetaQuery, iface: string): Promise<number> {
    await this.ensure(query);
    return Number((await query(`SELECT COUNT(*) AS n FROM "crm_erp_row" WHERE "interface_key" = @iface`, { iface })).recordset[0].n);
  }
}
