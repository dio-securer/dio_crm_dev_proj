// REQ-7: the SQL of the HIRA prospects run. crm_hira_clinic keeps every dental clinic of the last HIRA lists (the source as
// it came, one row per company and encrypted institution code), when it was first and last seen, when a full list no
// longer had it, the lead made from it and the owner the run last gave that lead. The record tables are only read here;
// leads are written through the record layer (crm-obj-store.ts) so that their change rows are kept.
import type { MetaQuery } from './crm-meta-version-store';
import type { ObjectShape } from './crm-obj-names';
import { columnFor, quote, tableOf } from './crm-obj-names';
import { dateTimeParam } from './sql-params';
import type { KnownPlace } from '../integration/hira/hira-match';

export const CRM_HIRA_CLINIC_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS "crm_hira_clinic" ("company_id" BIGINT NOT NULL, "code" VARCHAR(400) NOT NULL, "data" JSONB NOT NULL,
    "district_code" VARCHAR(20) NULL, "outcome" VARCHAR(20) NOT NULL, "matched_kind" VARCHAR(20) NULL, "matched_id" VARCHAR(40) NULL,
    "lead_id" BIGINT NULL, "assigned_owner" VARCHAR(100) NULL, "mark" BIGINT NULL,
    "first_seen_at" TIMESTAMPTZ NOT NULL, "seen_at" TIMESTAMPTZ NOT NULL, "gone_at" TIMESTAMPTZ NULL,
    CONSTRAINT "pk_crm_hira_clinic" PRIMARY KEY ("company_id", "code"))`,
  `CREATE INDEX IF NOT EXISTS "ix_crm_hira_clinic_lead" ON "crm_hira_clinic" ("company_id", "lead_id")`,
];
export const HIRA_TABLE_EXISTS = `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'crm_hira_clinic'`;

export interface ClinicRow { code: string; leadId: number | null; assignedOwner: string | null; goneAt: string | null }
export interface ClinicWrite {
  company: number; code: string; data: unknown; district: string | null; outcome: string; matchedKind: string | null; matchedId: string | null;
  leadId: number | null; assignedOwner: string | null; mark: number; at: Date;
}

const col = (shape: ObjectShape, key: string): string | null => {
  const f = shape.fields.find(x => x.key === key);
  return f ? quote(columnFor(shape, f)) : null;
};
const sel = (shape: ObjectShape, key: string, as: string) => `${col(shape, key) ?? 'NULL'} AS "${as}"`;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

export async function ensureClinicTable(q: MetaQuery): Promise<void> { for (const s of CRM_HIRA_CLINIC_SCHEMA) await q(s); }
export async function clinicTableExists(q: MetaQuery): Promise<boolean> { return (await q(HIRA_TABLE_EXISTS)).recordset.length > 0; }

export async function readClinics(q: MetaQuery, company: number): Promise<Map<string, ClinicRow>> {
  const rows = (await q(`SELECT "code", "lead_id", "assigned_owner", "gone_at" FROM "crm_hira_clinic" WHERE "company_id" = @company`, { company })).recordset;
  return new Map(rows.map(r => [String(r.code), { code: String(r.code), leadId: r.lead_id == null ? null : Number(r.lead_id),
    assignedOwner: str(r.assigned_owner), goneAt: r.gone_at == null ? null : new Date(String(r.gone_at)).toISOString() }]));
}

export async function writeClinic(q: MetaQuery, w: ClinicWrite): Promise<void> {
  await q(`INSERT INTO "crm_hira_clinic" ("company_id", "code", "data", "district_code", "outcome", "matched_kind", "matched_id", "lead_id",
      "assigned_owner", "mark", "first_seen_at", "seen_at", "gone_at")
    VALUES (@company, @code, CAST(@data AS jsonb), @district, @outcome, @matchedKind, @matchedId, @leadId, @owner, @mark, @at, @at, NULL)
    ON CONFLICT ("company_id", "code") DO UPDATE SET "data" = EXCLUDED."data", "district_code" = EXCLUDED."district_code",
      "outcome" = EXCLUDED."outcome", "matched_kind" = EXCLUDED."matched_kind", "matched_id" = EXCLUDED."matched_id",
      "lead_id" = COALESCE(EXCLUDED."lead_id", "crm_hira_clinic"."lead_id"), "assigned_owner" = EXCLUDED."assigned_owner",
      "mark" = EXCLUDED."mark", "seen_at" = EXCLUDED."seen_at", "gone_at" = NULL`,
  { company: w.company, code: w.code, data: JSON.stringify(w.data), district: w.district, outcome: w.outcome, matchedKind: w.matchedKind,
    matchedId: w.matchedId, leadId: w.leadId, owner: w.assignedOwner, mark: w.mark, at: dateTimeParam(w.at) });
}

/** After a whole list: the clinics it did not have are marked gone; returns their lead ids (only the newly gone). */
export async function markGone(q: MetaQuery, company: number, mark: number, at: Date): Promise<number[]> {
  const rows = (await q(`UPDATE "crm_hira_clinic" SET "gone_at" = @at WHERE "company_id" = @company AND "gone_at" IS NULL
    AND ("mark" IS NULL OR "mark" <> @mark) RETURNING "lead_id"`, { company, mark, at: dateTimeParam(at) })).recordset;
  return rows.map(r => r.lead_id).filter(v => v !== null && v !== undefined).map(Number);
}

/** Accounts and leads of the company with the values the duplicate check compares. */
export async function readKnownPlaces(q: MetaQuery, company: number, account: ObjectShape, lead: ObjectShape): Promise<KnownPlace[]> {
  const read = async (shape: ObjectShape, kind: KnownPlace['kind'], name: string) =>
    (await q(`SELECT "id", ${sel(shape, 'encrypted_institution_code', 'code')}, ${sel(shape, name, 'name')}, ${sel(shape, 'phone', 'phone')},
      ${sel(shape, 'address', 'address')} FROM ${quote(tableOf(shape))} WHERE "company_id" = @company`, { company })).recordset
      .map(r => ({ kind, id: String(r.id), code: str(r.code), name: str(r.name), phone: str(r.phone), address: str(r.address) }));
  return [...await read(account, 'account', 'name'), ...await read(lead, 'lead', 'hospital_name')];
}

/** Active CRM users of the company by ERP employee number (crm_user.erp_user_code), as owner keys (public ids). */
export async function usersByEmployeeNo(q: MetaQuery, company: number): Promise<Map<string, string>> {
  const rows = (await q(`SELECT "erp_user_code", public_id::text AS "public_id" FROM "crm_user" WHERE "company_id" = @company
    AND "is_active" = true AND "deleted_yn" = false AND "erp_user_code" IS NOT NULL`, { company })).recordset;
  return new Map(rows.map(r => [String(r.erp_user_code).trim(), String(r.public_id)]));
}
export async function userByLogin(q: MetaQuery, company: number, login: string): Promise<string | null> {
  const rows = (await q(`SELECT public_id::text AS "public_id" FROM "crm_user" WHERE "company_id" = @company AND "login_id" = @login
    AND "is_active" = true AND "deleted_yn" = false`, { company, login })).recordset;
  return rows.length ? String(rows[0].public_id) : null;
}
export async function companyCodeOf(q: MetaQuery, company: number): Promise<string | null> {
  const rows = (await q(`SELECT "company_code" FROM "crm_company" WHERE "company_id" = @company`, { company })).recordset;
  return rows.length && rows[0].company_code != null ? String(rows[0].company_code) : null;
}

/** Open HIRA leads (source HIRA, state NEW) per owner: the load that spreads new leads in a district with several owners. */
export async function hiraLoad(q: MetaQuery, company: number, lead: ObjectShape): Promise<Map<string, number>> {
  const owner = col(lead, 'owner_name'), source = col(lead, 'lead_source'), status = col(lead, 'status');
  if (!owner || !source || !status) return new Map();
  const rows = (await q(`SELECT ${owner} AS "owner", COUNT(*) AS "n" FROM ${quote(tableOf(lead))} WHERE "company_id" = @company
    AND ${source} = 'HIRA' AND ${status} = 'NEW' AND ${owner} IS NOT NULL GROUP BY ${owner}`, { company })).recordset;
  return new Map(rows.map(r => [String(r.owner), Number(r.n)]));
}

/** The copied rows of the ERP area owner table (crm_erp_row), with their flag and whether the full pass found them gone. */
export async function areaOwnerCopies(q: MetaQuery, table: string): Promise<{ data: Record<string, string | null>; flag: string | null; gone: boolean }[]> {
  const exists = (await q(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'crm_erp_row'`)).recordset.length;
  if (!exists) return [];
  const rows = (await q(`SELECT "data", "flag", "gone_at" FROM "crm_erp_row" WHERE "interface_key" = @table`, { table })).recordset;
  return rows.map(r => ({ data: (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as Record<string, string | null>,
    flag: str(r.flag), gone: r.gone_at !== null && r.gone_at !== undefined }));
}
