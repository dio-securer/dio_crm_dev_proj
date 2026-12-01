// The SQL of moving old records into engine objects (F9-3, docs/framework/design/F9-migration.md §3, §5): the old rows of
// one company in batches, the link table (old row <-> engine record) and the last change of linked records. Parameterised;
// table and column names come from the engine's migration map and the published object, through quote().
import type { MigrationMap } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { ObjectShape, quote, tableOf } from './crm-obj-names';
import { dateTimeParam } from './sql-params';

export const LINK_TABLE = 'crm_migration_link';
export const LINK_DDL = `IF OBJECT_ID(N'dbo.${LINK_TABLE}', N'U') IS NULL
CREATE TABLE dbo.[${LINK_TABLE}] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_${LINK_TABLE}] PRIMARY KEY, [company_id] BIGINT NOT NULL, [object_key] NVARCHAR(100) NOT NULL, [source_table] NVARCHAR(128) NOT NULL, [source_id] NVARCHAR(100) NOT NULL, [record_id] BIGINT NOT NULL, [source_hash] NVARCHAR(64) NOT NULL, [source_created_at] DATETIME2(3) NULL, [source_updated_at] DATETIME2(3) NULL, [migrated_at] DATETIME2(3) NOT NULL, [run_id] NVARCHAR(100) NOT NULL)`;
export const LINK_INDEX = `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_${LINK_TABLE}_source' AND object_id = OBJECT_ID(N'dbo.${LINK_TABLE}'))
CREATE INDEX [ix_${LINK_TABLE}_source] ON dbo.[${LINK_TABLE}] ([company_id], [object_key], [source_table], [source_id])`;
/** One run at a time per database: two runs must never link the same old row twice. */
export const MIGRATION_LOCK = `DECLARE @lock INT;
EXEC @lock = sp_getapplock @Resource = N'crm_migration', @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 30000;
IF @lock < 0 THROW 51000, N'CRM_MIGRATION_LOCK', 1;`;

export const LINK_TABLE_EXISTS = `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @name`;

export type OldRowRead = Record<string, unknown> & { source_order: number; source_id: string; source_deleted: unknown; owner_public_id: string | null };

/** The next batch of old rows of a company after `after` (the order column), with the owner's public id. */
export async function readOldRows(query: MetaQuery, map: MigrationMap, company: number, after: number, limit: number): Promise<OldRowRead[]> {
  const owner = map.columns.find(c => c.convert === 'owner')?.source;
  const cols = [...new Set(map.columns.map(c => c.source))].map(c => `o.${quote(c)}`);
  const text = `SELECT o.${quote(map.orderColumn)} AS source_order, o.${quote(map.sourceKey)} AS source_id, o.${quote(map.deletedColumn)} AS source_deleted, `
    + `o.[created_at] AS source_created_at, o.[updated_at] AS source_updated_at, ${owner ? 'u.[public_id]' : 'NULL'} AS owner_public_id, ${cols.join(', ')} `
    + `FROM dbo.${quote(map.sourceTable)} o`
    + (owner ? ` LEFT JOIN dbo.[crm_user] u ON u.[user_id] = o.${quote(owner)} AND u.[company_id] = o.[company_id] AND u.[deleted_yn] = 0` : '')
    + ` WHERE o.[company_id] = @company AND o.${quote(map.orderColumn)} > @after ORDER BY o.${quote(map.orderColumn)} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;
  const rows = (await query(text, { company, after, offset: 0, limit })).recordset as OldRowRead[];
  return rows.map(r => ({ ...r, source_order: Number(r.source_order), source_id: String(r.source_id).toUpperCase(),
    owner_public_id: r.owner_public_id === null || r.owner_public_id === undefined ? null : String(r.owner_public_id).toUpperCase() }));
}

export interface LinkRow { id: number; sourceId: string; recordId: number; hash: string; migratedAt: string }
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const inList = (prefix: string, values: readonly unknown[], params: Record<string, unknown>) =>
  values.map((v, i) => { params[`${prefix}${i}`] = v; return `@${prefix}${i}`; }).join(', ');

export async function readLinks(query: MetaQuery, map: MigrationMap, company: number, sourceIds: readonly string[]): Promise<Map<string, LinkRow>> {
  if (!sourceIds.length) return new Map();
  const params: Record<string, unknown> = { company, object: map.object, table: map.sourceTable };
  const text = `SELECT [id], [source_id], [record_id], [source_hash], [migrated_at] FROM dbo.[${LINK_TABLE}] WHERE [company_id] = @company `
    + `AND [object_key] = @object AND [source_table] = @table AND [source_id] IN (${inList('s', sourceIds, params)})`;
  const out = new Map<string, LinkRow>();
  for (const r of (await query(text, params)).recordset) {
    out.set(String(r.source_id), { id: Number(r.id), sourceId: String(r.source_id), recordId: Number(r.record_id), hash: String(r.source_hash), migratedAt: iso(r.migrated_at) });
  }
  return out;
}

/** The last change of each linked record that still exists (id -> ISO time). */
export async function readRecordTimes(query: MetaQuery, shape: ObjectShape, company: number, ids: readonly number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const params: Record<string, unknown> = { company };
  const text = `SELECT [id], [updated_at] FROM dbo.${quote(tableOf(shape))} WHERE [company_id] = @company AND [id] IN (${inList('r', ids, params)})`;
  return new Map((await query(text, params)).recordset.map(r => [Number(r.id), iso(r.updated_at)]));
}

export interface LinkWrite { company: number; map: MigrationMap; sourceId: string; recordId: number; hash: string; createdAt: unknown; updatedAt: unknown; at: Date; runId: string }
const when = (v: unknown) => dateTimeParam(v === null || v === undefined ? null : v instanceof Date ? v : String(v));

export async function insertLink(query: MetaQuery, w: LinkWrite): Promise<void> {
  await query(`INSERT INTO dbo.[${LINK_TABLE}] ([company_id], [object_key], [source_table], [source_id], [record_id], [source_hash], [source_created_at], [source_updated_at], [migrated_at], [run_id]) `
    + 'VALUES (@company, @object, @table, @source, @record, @hash, @created, @updated, @at, @run)',
  { company: w.company, object: w.map.object, table: w.map.sourceTable, source: w.sourceId, record: w.recordId, hash: w.hash,
    created: when(w.createdAt), updated: when(w.updatedAt), at: dateTimeParam(w.at), run: w.runId });
}

export async function updateLink(query: MetaQuery, id: number, w: LinkWrite): Promise<void> {
  await query(`UPDATE dbo.[${LINK_TABLE}] SET [source_hash] = @hash, [source_updated_at] = @updated, [migrated_at] = @at, [run_id] = @run WHERE [id] = @id`,
    { id, hash: w.hash, updated: when(w.updatedAt), at: dateTimeParam(w.at), run: w.runId });
}
