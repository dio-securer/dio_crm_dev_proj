// Moving old records into an engine object (F9-3, docs/framework/design/F9-migration.md §3, §5). One company, old rows in
// batches by their order column; each row is mapped and checked by the engine (mapRow, importCheck) and decided against its
// link (decideRow). A dry run (the default) decides and reports, and writes nothing. With `apply`, each batch is one
// transaction: the published version must still be the one checked, new records and changed fields are written with their
// change rows, and the links with them. Old tables are only read. Records are never deleted; an engine record changed
// after its last move is never overwritten (CONFLICT_EDITED). Which companies may be written is the caller's decision.
import { createHash } from 'node:crypto';
import { MIGRATION_MAPS, changedValues, decideRow, fingerprintOf, importCheck, mapRow, migrationReport } from '@dio-crm/engine';
import type { ImportError, MigrationNoteCode, MigrationReport, RecordValue, RowResult, RuntimeModel } from '@dio-crm/engine';
import { PublishedCheck, assertStillPublished } from './crm-meta-published';
import type { MetaTransactional } from './crm-meta-version-store';
import type { ObjectShape } from './crm-obj-names';
import { recordTx } from './crm-obj-store';
import { LINK_DDL, LINK_INDEX, LINK_TABLE, LINK_TABLE_EXISTS, MIGRATION_LOCK, LinkRow, OldRowRead, insertLink, readLinks, readOldRows, readRecordTimes, updateLink } from './crm-migration-sql';

export interface MigrationPublished { model: RuntimeModel; shape(objectKey: string): Promise<ObjectShape>; check?: PublishedCheck }
export interface MigrationOptions {
  objectKey: string;
  companyId: number;
  apply: boolean;
  runId: string;
  batch?: number;
  now?: () => Date;
}
export class MigrationError extends Error { constructor(readonly code: string) { super(code); this.name = 'MigrationError'; } }

const BATCH = 500;
const hashOf = (values: Record<string, RecordValue>) => createHash('sha256').update(fingerprintOf(values)).digest('hex');
const isDeleted = (v: unknown) => v === true || v === 1 || v === '1';

interface Planned { row: OldRowRead; result: RowResult; values?: Record<string, RecordValue>; hash: string }

function plan(model: RuntimeModel, objectKey: string, row: OldRowRead): Planned {
  const map = MIGRATION_MAPS[objectKey];
  const mapped = mapRow(map, row, () => row.owner_public_id ?? undefined, model);
  const checked = importCheck(model, objectKey, mapped.values);
  const notes: MigrationNoteCode[] = [...mapped.notes, ...(checked.ok ? checked.notes : [])];
  const name = typeof mapped.values[map.nameField] === 'string' ? String(mapped.values[map.nameField]) : undefined;
  const result: RowResult = { sourceId: row.source_id, ...(name ? { name } : {}), outcome: 'NEW', ...(notes.length ? { notes } : {}) };
  if (!checked.ok) return { row, result: { ...result, errors: checked.errors as ImportError[] }, hash: '' };
  return { row, result, values: checked.values, hash: hashOf(checked.values) };
}

export async function runMigration(db: MetaTransactional, published: () => Promise<MigrationPublished | undefined>, opts: MigrationOptions): Promise<MigrationReport> {
  const map = MIGRATION_MAPS[opts.objectKey];
  if (!map) throw new MigrationError('MIGRATION_UNKNOWN_OBJECT');
  const current = await published();
  if (!current) throw new MigrationError('MIGRATION_NOTHING_PUBLISHED');
  const shape = await current.shape(opts.objectKey);
  const now = opts.now ?? (() => new Date());
  const scope = { companyId: opts.companyId, actor: `migration:${opts.runId}` };
  const results: RowResult[] = [];
  const missing = map.columns.map(c => c.field).filter(k => current.model.field(opts.objectKey, k)?.key !== k);
  if (missing.length) throw new MigrationError(`MIGRATION_FIELDS_MISSING ${missing.join(',')}`);
  // The link table is made by the first run that writes; a dry run creates nothing and, without the table, sees no links.
  const linked = opts.apply
    ? await db.transaction(async q => { await q(MIGRATION_LOCK); await q(LINK_DDL); await q(LINK_INDEX); return true; })
    : await db.transaction(async q => (await q(LINK_TABLE_EXISTS, { name: LINK_TABLE })).recordset.length > 0);
  // Order columns are identities that start at 1.
  let after = 0;
  for (;;) {
    const rows = await db.transaction(q => readOldRows(q, map, opts.companyId, after, opts.batch ?? BATCH));
    if (!rows.length) break;
    after = rows[rows.length - 1].source_order;
    const planned = rows.map(r => plan(current.model, opts.objectKey, r));
    const at = now();
    await db.transaction(async query => {
      if (opts.apply) {
        await query(MIGRATION_LOCK);
        if (current.check) await assertStillPublished(query, current.check, 'shared');
      }
      const links = !linked ? new Map<string, LinkRow>() : await readLinks(query, map, opts.companyId, planned.map(p => p.row.source_id));
      const times = await readRecordTimes(query, shape, opts.companyId, [...links.values()].map(l => l.recordId));
      const tx = recordTx(query, at);
      for (const p of planned) {
        const link = links.get(p.row.source_id);
        const outcome = decideRow({ deleted: isDeleted(p.row.source_deleted), refused: !p.values, hash: p.hash,
          ...(link ? { link: { hash: link.hash, migratedAt: link.migratedAt } } : {}), recordUpdatedAt: link ? times.get(link.recordId) : undefined });
        // A deleted old row is skipped as it is: what its values would have needed is not reported.
        results.push(outcome === 'DELETED' ? { sourceId: p.result.sourceId, ...(p.result.name ? { name: p.result.name } : {}), outcome } : { ...p.result, outcome });
        if (!opts.apply || !p.values) continue;
        const write = { company: opts.companyId, map, sourceId: p.row.source_id, hash: p.hash, createdAt: p.row.source_created_at, updatedAt: p.row.source_updated_at, at, runId: opts.runId };
        if (outcome === 'NEW') {
          const made = await tx.insert(shape, scope, p.values);
          await insertLink(query, { ...write, recordId: Number(made.id) });
        } else if (outcome === 'UPDATE' && link) {
          const before = await tx.getForUpdate(shape, scope, { kind: 'all' }, link.recordId);
          if (!before) throw new MigrationError('MIGRATION_RECORD_GONE');
          const changed = changedValues(p.values, before.values);
          if (Object.keys(changed).length) await tx.update(shape, scope, before, changed);
          await updateLink(query, link.id, { ...write, recordId: link.recordId });
        }
      }
    });
  }
  return migrationReport(map, { company: opts.companyId, apply: opts.apply, runId: opts.runId }, results);
}

