import { CRM_META_SCHEMA } from './crm-meta-schema';
import { dateTimeParam } from './sql-params';
import { syncPublishedNames } from './crm-obj-name-sync';
import { syncPublishedLookups } from './crm-meta-lookup';
// MS SQL adapter of the engine's metadata VersionStore port (packages/engine/src/versions/types.ts).
// The shapes below mirror that port; crm-meta-version-store.spec.ts runs the engine service on this adapter.
type Row = Record<string, unknown>;
export type MetaQuery = (text: string, params?: Record<string, unknown>) => Promise<{ recordset: Row[] }>;
/** The part of DatabaseService this adapter needs: one transaction that hands out a query function. */
export interface MetaTransactional { transaction<T>(work: (query: MetaQuery) => Promise<T>): Promise<T> }

type Status = 'staging' | 'published' | 'superseded' | 'rolled_back' | 'discarded';
interface File { path: string; content: string }
export interface MetaVersionRecord { id: number; status: Status; files: File[]; createdBy: string; createdAt: string; publishedAt?: string; previousId?: number; note?: string; baseId?: number }
type Change = Partial<Pick<MetaVersionRecord, 'status' | 'publishedAt' | 'previousId'>>;
interface MetaEvent { versionId: number; action: string; actor: string; at: string; fromVersionId?: number; acknowledged?: unknown[] }
export interface MetaVersionTx {
  lockPointer(): Promise<number | undefined>;
  setPointer(id: number | undefined): Promise<void>;
  get(id: number): Promise<MetaVersionRecord | undefined>;
  insert(version: Omit<MetaVersionRecord, 'id'>): Promise<number>;
  update(id: number, change: Change): Promise<void>;
  addEvent(event: MetaEvent): Promise<void>;
  list(limit: number, before?: number): Promise<Omit<MetaVersionRecord, 'files'>[]>;
}

/** Only these columns can be changed by update(); the SET list is built from this table, never from input names. */
const UPDATABLE: Record<keyof Change, string> = { status: 'status', publishedAt: 'published_at', previousId: 'previous_id' };
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? undefined : String(v));
const date = (v: string | undefined) => dateTimeParam(v);
const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));

function toRecord(r: Row): MetaVersionRecord {
  const out: MetaVersionRecord = { id: Number(r.id), status: r.status as Status, files: JSON.parse(String(r.files_json)), createdBy: String(r.created_by), createdAt: iso(r.created_at)! };
  const publishedAt = iso(r.published_at), previousId = num(r.previous_id);
  if (publishedAt !== undefined) out.publishedAt = publishedAt;
  if (previousId !== undefined) out.previousId = previousId;
  if (r.note !== null && r.note !== undefined) out.note = String(r.note);
  const baseId = num(r.base_id);
  if (baseId !== undefined) out.baseId = baseId;
  return out;
}

export function metaVersionTx(query: MetaQuery): MetaVersionTx {
  const tx: MetaVersionTx = {
    async lockPointer() {
      const r = await query('SELECT published_version_id FROM dbo.crm_meta_pointer WITH (UPDLOCK, HOLDLOCK) WHERE id = 1');
      if (!r.recordset.length) throw new Error('CRM_META_SCHEMA_MISSING');
      return num(r.recordset[0].published_version_id);
    },
    async setPointer(id) {
      await query('UPDATE dbo.crm_meta_pointer SET published_version_id = @id WHERE id = 1', { id: id ?? null });
      // The names of record tables and columns follow the pointer in the same transaction: what the new version no
      // longer has is retired, so a later object or field of that name cannot reach the old rows (crm-obj-name-sync.ts).
      const files = id === undefined ? undefined : (await tx.get(id))?.files ?? [];
      await syncPublishedNames(query, files);
      // F12: the lookup tables of the menu and the dictionary follow the pointer too (crm-meta-lookup.ts).
      await syncPublishedLookups(query, id, files);
    },
    async get(id) {
      const r = await query('SELECT id, status, files_json, created_by, created_at, published_at, previous_id, note, base_id FROM dbo.crm_meta_version WHERE id = @id', { id });
      return r.recordset.length ? toRecord(r.recordset[0]) : undefined;
    },
    async insert(v) {
      const r = await query(
        `INSERT INTO dbo.crm_meta_version (status, files_json, created_by, created_at, published_at, previous_id, note, base_id)
OUTPUT INSERTED.id VALUES (@status, @files, @createdBy, @createdAt, @publishedAt, @previousId, @note, @baseId)`,
        { status: v.status, files: JSON.stringify(v.files), createdBy: v.createdBy, createdAt: date(v.createdAt), publishedAt: date(v.publishedAt), previousId: v.previousId ?? null, note: v.note ?? null, baseId: v.baseId ?? null });
      return Number(r.recordset[0].id);
    },
    async update(id, change) {
      const keys = (Object.keys(change) as (keyof Change)[]).filter(k => k in UPDATABLE);
      if (!keys.length) return;
      const params: Record<string, unknown> = { id };
      for (const k of keys) params[k] = k === 'publishedAt' ? date(change.publishedAt) : change[k] ?? null;
      await query(`UPDATE dbo.crm_meta_version SET ${keys.map(k => `${UPDATABLE[k]} = @${k}`).join(', ')} WHERE id = @id`, params);
    },
    /** F11-5: newest first, without the files. */
    async list(limit, before) {
      const r = await query(`SELECT id, status, created_by, created_at, published_at, previous_id, note, base_id FROM dbo.crm_meta_version
WHERE (@before IS NULL OR id < @before) ORDER BY id DESC OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`, { before: before ?? null, offset: 0, limit });
      return r.recordset.map(row => { const { files: _files, ...rest } = toRecord({ ...row, files_json: '[]' }); return rest; });
    },
    async addEvent(e) {
      await query('INSERT INTO dbo.crm_meta_event (version_id, action, actor, at, from_version_id, acknowledged_json) VALUES (@versionId, @action, @actor, @at, @fromVersionId, @acknowledged)',
        { versionId: e.versionId, action: e.action, actor: e.actor, at: date(e.at), fromVersionId: e.fromVersionId ?? null, acknowledged: e.acknowledged?.length ? JSON.stringify(e.acknowledged) : null });
    },
  };
  return tx;
}

/** The VersionStore: every engine operation runs in one database transaction. */
export class SqlMetaVersionStore {
  constructor(private readonly db: MetaTransactional) {}
  transaction<T>(work: (tx: MetaVersionTx) => Promise<T>): Promise<T> {
    return this.db.transaction(query => work(metaVersionTx(query)));
  }
}

/** Creates the crm_meta_* tables when they are missing. */
export async function applyCrmMetaSchema(db: MetaTransactional): Promise<void> {
  await db.transaction(async query => { for (const s of CRM_META_SCHEMA) await query(s); });
}
