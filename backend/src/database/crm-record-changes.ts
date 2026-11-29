// Change log of metadata-object records (F3-5): every create and update writes one row per changed field, in the same
// transaction as the record. The lead's exclusion history (status, exclusion reason) is read from here, and so is any
// other object's history. Rows are keyed by the record table, which keeps its name when an object is renamed.
import type { RecordValue } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { ObjectShape, tableOf } from './crm-obj-names';
import type { RecordScope } from './crm-obj-sql';
import { dateTimeParam } from './sql-params';

export const CRM_RECORD_CHANGE_SCHEMA = `IF OBJECT_ID(N'dbo.crm_record_change', N'U') IS NULL
CREATE TABLE dbo.[crm_record_change] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_crm_record_change] PRIMARY KEY, [company_id] BIGINT NOT NULL, [record_table] NVARCHAR(128) NOT NULL, [record_id] BIGINT NOT NULL, [field_key] NVARCHAR(100) NOT NULL, [old_value] NVARCHAR(MAX) NULL, [new_value] NVARCHAR(MAX) NULL, [changed_at] DATETIME2(3) NOT NULL, [changed_by] NVARCHAR(100) NOT NULL)`;
export const CRM_RECORD_CHANGE_INDEX = `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_crm_record_change_record' AND object_id = OBJECT_ID(N'dbo.crm_record_change'))
CREATE INDEX [ix_crm_record_change_record] ON dbo.[crm_record_change] ([company_id], [record_table], [record_id])`;

export interface RecordChange { field: string; from: RecordValue; to: RecordValue; at: string; by: string }

const text = (v: RecordValue | undefined) => (v === null || v === undefined ? null : JSON.stringify(v));
const back = (v: unknown): RecordValue => (v === null || v === undefined ? null : (JSON.parse(String(v)) as RecordValue));

/** The fields whose value differs; on create (`before` undefined) every field given a value. System fields are left out. */
export function changedFields(object: ObjectShape, before: Record<string, RecordValue> | undefined, after: Record<string, RecordValue>): string[] {
  return object.fields.filter(f => !f.system && text(before?.[f.key]) !== text(after[f.key])).map(f => f.key);
}

export async function writeChanges(query: MetaQuery, object: ObjectShape, scope: RecordScope, id: number,
  before: Record<string, RecordValue> | undefined, after: Record<string, RecordValue>, at: Date): Promise<void> {
  const fields = changedFields(object, before, after);
  if (!fields.length) return;
  await query(CRM_RECORD_CHANGE_SCHEMA);
  await query(CRM_RECORD_CHANGE_INDEX);
  for (const field of fields) {
    await query(`INSERT INTO dbo.[crm_record_change] ([company_id], [record_table], [record_id], [field_key], [old_value], [new_value], [changed_at], [changed_by]) VALUES (@company, @table, @record, @field, @old, @new, @at, @by)`,
      { company: scope.companyId, table: tableOf(object), record: id, field, old: text(before?.[field]), new: text(after[field]), at: dateTimeParam(at), by: scope.actor });
  }
}

/** The changes of one record, oldest first, limited to `fields` (the ones the caller may read). */
export async function readChanges(query: MetaQuery, object: ObjectShape, scope: RecordScope, id: number, fields: readonly string[]): Promise<RecordChange[]> {
  await query(CRM_RECORD_CHANGE_SCHEMA);
  const rows = (await query(`SELECT [field_key], [old_value], [new_value], [changed_at], [changed_by] FROM dbo.[crm_record_change] WHERE [company_id] = @company AND [record_table] = @table AND [record_id] = @record ORDER BY [id]`,
    { company: scope.companyId, table: tableOf(object), record: id })).recordset as Record<string, unknown>[];
  const allowed = new Set(fields);
  return rows.filter(r => allowed.has(String(r.field_key))).map(r => ({
    field: String(r.field_key), from: back(r.old_value), to: back(r.new_value),
    at: (r.changed_at instanceof Date ? r.changed_at : new Date(String(r.changed_at))).toISOString(), by: String(r.changed_by),
  }));
}
