// The record store of metadata objects (F2-4): runs the statements of crm-obj-sql.ts and turns rows back into values.
// The engine API decides what may be written; this layer only reads and writes inside the company and access condition.
import type { AccessPredicate, RecordValue } from '@dio-crm/engine';
import { formulaValues } from '@dio-crm/engine';
import type { FieldDef } from '@dio-crm/contracts/metadata';
import { MetaQuery, MetaTransactional } from './crm-meta-version-store';
import { PublishedCheck, assertStillPublished } from './crm-meta-published';
import { ObjectShape, columnFor, tableOf } from './crm-obj-names';
import { RecordFiles } from './crm-record-files';
import { RecordChange, readChanges, writeChanges } from './crm-record-changes';
import { ApprovalTx, approvalTx } from './crm-approvals';
import { NotificationTx, notificationTx } from './crm-engine-notifications';
import { ListQuery, Page, RecordScope, Statement, countStatement, deleteStatement, totalStatement, getStatement, insertStatement, listStatement, referencedStatement, sameStatement, updateStatement } from './crm-obj-sql';

export interface StoredRecord { id: string; values: Record<string, RecordValue> }
const run = (query: MetaQuery, s: Statement) => query(s.text, s.params);
/** REQ-6: the written values with every calculated field worked out over the whole record after the write. */
const withFormulas = (object: ObjectShape, before: Record<string, RecordValue> | undefined, values: Record<string, RecordValue>) =>
  ({ ...values, ...formulaValues(object.fields, { ...(before ?? {}), ...values }) });

function valueOf(field: FieldDef, raw: unknown): RecordValue {
  if (raw === null || raw === undefined) return null;
  switch (field.type) {
    case 'datetime': return (raw instanceof Date ? raw : new Date(String(raw))).toISOString();
    case 'date': return raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    case 'boolean': return typeof raw === 'number' ? raw !== 0 : Boolean(raw);
    // BIGINT arrives as a string from the mssql driver.
    case 'integer': case 'decimal': return Number(raw);
    default: return String(raw);
  }
}

export function recordOf(object: ObjectShape, row: Record<string, unknown>): StoredRecord {
  const values: Record<string, RecordValue> = {};
  for (const f of object.fields) values[f.key] = valueOf(f, row[columnFor(object, f)]);
  return { id: String(row.id), values };
}

/** Record work inside one transaction (F3-6 engine actions): read with an update lock, insert, update; each write logs its changes. */
export interface RecordTx {
  getForUpdate(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number): Promise<StoredRecord | undefined>;
  insert(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>): Promise<StoredRecord>;
  update(object: ObjectShape, scope: RecordScope, before: StoredRecord, values: Record<string, RecordValue>): Promise<StoredRecord>;
  /** F11: whether any row of `object` in the company points at `id` through the reference `field`. */
  referenced(object: ObjectShape, scope: RecordScope, field: string, id: number): Promise<boolean>;
  /** F16-3: the sum of `field` and the row count of `object` whose reference `via` is `id` (every row of the company). */
  total(object: ObjectShape, scope: RecordScope, via: string, id: number, field?: string): Promise<{ sum: number; count: number }>;
  /** F17-2: how many other rows of the company hold these values (`uniqueKeys`); optional for stores made before F17. */
  same?(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>, except?: number): Promise<number>;
  /** F11: deletes the locked row `before`; the change log keeps every old value (new value empty). */
  remove(object: ObjectShape, scope: RecordScope, before: StoredRecord): Promise<void>;
  /** F14-5: the record's attached files are marked deleted with it (the bytes stay, see crm-record-files.ts). */
  /** Approval requests and steps (F5-2), on the same connection and in the same transaction. */
  approvals: ApprovalTx;
  /** In-app notifications (F5-2), written with the event they tell of. */
  notifications: NotificationTx;
}
/** Exported for the migration runner (F9-3), which writes records and their links in one transaction. */
export function recordTx(query: MetaQuery, at: Date): RecordTx {
  const reread = async (object: ObjectShape, scope: RecordScope, id: number) => recordOf(object, (await run(query, getStatement(object, scope, { kind: 'all' }, id, false))).recordset[0]);
  return {
    approvals: approvalTx(query, at),
    notifications: notificationTx(query, at),
    async getForUpdate(object, scope, predicate, id) {
      if (predicate.kind === 'none') return undefined;
      const [row] = (await run(query, getStatement(object, scope, predicate, id, true))).recordset;
      return row ? recordOf(object, row) : undefined;
    },
    async insert(object, scope, values) {
      const id = Number((await run(query, insertStatement(object, scope, withFormulas(object, undefined, values), at))).recordset[0].id);
      const created = await reread(object, scope, id);
      await writeChanges(query, object, scope, id, undefined, created.values, at);
      return created;
    },
    async referenced(object, scope, field, id) {
      return (await run(query, referencedStatement(object, scope, field, id))).recordset.length > 0;
    },
    async total(object, scope, via, id, field) {
      const [row] = (await run(query, totalStatement(object, scope, via, id, field))).recordset;
      return { sum: Number(row?.total ?? 0), count: Number(row?.n ?? 0) };
    },
    async same(object, scope, values, except) {
      return Number((await run(query, sameStatement(object, scope, values, except))).recordset[0]?.n ?? 0);
    },
    async remove(object, scope, before) {
      const id = Number(before.id);
      await run(query, deleteStatement(object, scope, id));
      const gone = Object.fromEntries(Object.keys(before.values).map(k => [k, null]));
      await writeChanges(query, object, scope, id, before.values, gone, at);
      await new RecordFiles().markDeletedForRecord(query, { companyId: scope.companyId, actor: scope.actor }, tableOf(object), id, at);
    },
    async update(object, scope, before, values) {
      const id = Number(before.id);
      await run(query, updateStatement(object, scope, id, withFormulas(object, before.values, values), at));
      const updated = await reread(object, scope, id);
      await writeChanges(query, object, scope, id, before.values, updated.values, at);
      return updated;
    },
  };
}

export class SqlObjectRecords {
  /** Runs `work` in one transaction; any throw rolls every write back. `check` as in insert. */
  transact<T>(at: Date, work: (tx: RecordTx) => Promise<T>, check?: PublishedCheck): Promise<T> {
    return this.db.transaction(async query => {
      if (check) await assertStillPublished(query, check, 'shared');
      return work(recordTx(query, at));
    });
  }

  constructor(private readonly db: MetaTransactional) {}

  list(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, page: Page, more: ListQuery = {}): Promise<StoredRecord[]> {
    if (predicate.kind === 'none') return Promise.resolve([]);
    return this.db.transaction(async query => (await run(query, listStatement(object, scope, predicate, page, more))).recordset.map(r => recordOf(object, r)));
  }

  /** Rows per value of `field` (F3-4); the engine API only asks for an enum field the actor can read. */
  count(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, field: string, more: ListQuery = {}): Promise<{ value: unknown; count: number }[]> {
    if (predicate.kind === 'none') return Promise.resolve([]);
    return this.db.transaction(async query => (await run(query, countStatement(object, scope, predicate, field, more))).recordset.map(r => ({ value: r.value ?? null, count: Number(r.n) })));
  }

  get(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number): Promise<StoredRecord | undefined> {
    if (predicate.kind === 'none') return Promise.resolve(undefined);
    return this.db.transaction(async query => {
      const [row] = (await run(query, getStatement(object, scope, predicate, id, false))).recordset;
      return row ? recordOf(object, row) : undefined;
    });
  }

  /**
   * `check` (here and in update): the version the values were validated for must still be the published one, checked
   * inside this transaction with the pointer held, so a row is never written under the rules of a version that is gone.
   */
  insert(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>, at: Date, check?: PublishedCheck): Promise<StoredRecord> {
    return this.db.transaction(async query => {
      if (check) await assertStillPublished(query, check, 'shared');
      const id = Number((await run(query, insertStatement(object, scope, withFormulas(object, undefined, values), at))).recordset[0].id);
      const [row] = (await run(query, getStatement(object, scope, { kind: 'all' }, id, false))).recordset;
      const created = recordOf(object, row);
      await writeChanges(query, object, scope, id, undefined, created.values, at);
      return created;
    });
  }

  /**
   * Reads the row with an update lock inside the access condition, lets `decide` return the change (or throw), writes it.
   * Undefined when the row does not exist for this actor; nothing is written then.
   */
  update(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number,
    decide: (current: StoredRecord) => Record<string, RecordValue>, at: Date, check?: PublishedCheck): Promise<StoredRecord | undefined> {
    if (predicate.kind === 'none') return Promise.resolve(undefined);
    return this.db.transaction(async query => {
      if (check) await assertStillPublished(query, check, 'shared');
      const [row] = (await run(query, getStatement(object, scope, predicate, id, true))).recordset;
      if (!row) return undefined;
      const before = recordOf(object, row);
      await run(query, updateStatement(object, scope, id, withFormulas(object, before.values, decide(before)), at));
      const [after] = (await run(query, getStatement(object, scope, { kind: 'all' }, id, false))).recordset;
      const updated = recordOf(object, after);
      await writeChanges(query, object, scope, id, before.values, updated.values, at);
      return updated;
    });
  }

  /** The change log of one record (F3-5); the engine API has already checked that the caller may read the record. */
  history(object: ObjectShape, scope: RecordScope, id: number, fields: readonly string[]): Promise<RecordChange[]> {
    return this.db.transaction(query => readChanges(query, object, scope, id, fields));
  }
}
