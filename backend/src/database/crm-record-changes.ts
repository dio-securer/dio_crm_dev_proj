// Change log of metadata-object records (F3-5): every create and update writes one row per changed field, in the same
// transaction as the record. The lead's exclusion history (status, exclusion reason) is read from here, and so is any
// other object's history. Rows are keyed by the record table and the field's physical column (crm_meta_obj_name), never
// by the field key: a retired key that is reused gets a fresh column, so the new field never shows the old one's values.
import type { RecordValue } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { ObjectShape, columnFor, tableOf } from './crm-obj-names';
import type { RecordScope } from './crm-obj-sql';
import { dateTimeParam } from './sql-params';

export const CRM_RECORD_CHANGE_SCHEMA = `IF OBJECT_ID(N'dbo.crm_record_change', N'U') IS NULL
CREATE TABLE dbo.[crm_record_change] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_crm_record_change] PRIMARY KEY, [company_id] BIGINT NOT NULL, [record_table] NVARCHAR(128) NOT NULL, [record_id] BIGINT NOT NULL, [field_column] NVARCHAR(128) NOT NULL, [old_value] NVARCHAR(MAX) NULL, [new_value] NVARCHAR(MAX) NULL, [changed_at] DATETIME2(3) NOT NULL, [changed_by] NVARCHAR(100) NOT NULL)`;
export const CRM_RECORD_CHANGE_INDEX = `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_crm_record_change_record' AND object_id = OBJECT_ID(N'dbo.crm_record_change'))
CREATE INDEX [ix_crm_record_change_record] ON dbo.[crm_record_change] ([company_id], [record_table], [record_id])`;

/**
 * A table made at c37f5be keyed rows by [field_key]. Give it [field_column] and let [field_key] be empty, so writes work
 * again. Its old rows have no column, so readChanges drops them: their history is hidden, never shown under a wrong field.
 */
export const CRM_RECORD_CHANGE_MIGRATIONS = [
  `IF COL_LENGTH(N'dbo.crm_record_change', N'field_column') IS NULL
ALTER TABLE dbo.[crm_record_change] ADD [field_column] NVARCHAR(128) NULL`,
  `IF COL_LENGTH(N'dbo.crm_record_change', N'field_key') IS NOT NULL
ALTER TABLE dbo.[crm_record_change] ALTER COLUMN [field_key] NVARCHAR(100) NULL`,
];
async function ensureTable(query: MetaQuery): Promise<void> {
  await query(CRM_RECORD_CHANGE_SCHEMA);
  for (const m of CRM_RECORD_CHANGE_MIGRATIONS) await query(m);
}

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
  await ensureTable(query);
  await query(CRM_RECORD_CHANGE_INDEX);
  for (const field of fields) {
    const column = columnFor(object, object.fields.find(f => f.key === field)!);
    await query(`INSERT INTO dbo.[crm_record_change] ([company_id], [record_table], [record_id], [field_column], [old_value], [new_value], [changed_at], [changed_by]) VALUES (@company, @table, @record, @field, @old, @new, @at, @by)`,
      { company: scope.companyId, table: tableOf(object), record: id, field: column, old: text(before?.[field]), new: text(after[field]), at: dateTimeParam(at), by: scope.actor });
  }
}

/**
 * The changes of one record, oldest first, limited to `fields` (the live fields the caller may read). A row whose column
 * maps to no such field (a removed or retired field, or one hidden from the caller) is dropped.
 */
export async function readChanges(query: MetaQuery, object: ObjectShape, scope: RecordScope, id: number, fields: readonly string[]): Promise<RecordChange[]> {
  await ensureTable(query);
  const rows = (await query(`SELECT [field_column], [old_value], [new_value], [changed_at], [changed_by] FROM dbo.[crm_record_change] WHERE [field_column] IS NOT NULL AND [company_id] = @company AND [record_table] = @table AND [record_id] = @record ORDER BY [id]`,
    { company: scope.companyId, table: tableOf(object), record: id })).recordset as Record<string, unknown>[];
  const byColumn = new Map<string, string>();
  for (const key of fields) { const f = object.fields.find(x => x.key === key); if (f && !f.system) byColumn.set(columnFor(object, f), key); }
  return rows.filter(r => byColumn.has(String(r.field_column))).map(r => ({
    field: byColumn.get(String(r.field_column))!, from: back(r.old_value), to: back(r.new_value),
    at: (r.changed_at instanceof Date ? r.changed_at : new Date(String(r.changed_at))).toISOString(), by: String(r.changed_by),
  }));
}
