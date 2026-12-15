// SQL of the record tables (F2-4). Values only ever travel as parameters with generated names (@p0, @p1, ...);
// identifiers come from metadata keys checked in crm-obj-names.ts. The engine's access predicate becomes a WHERE condition.
import type { AccessPredicate, RecordValue } from '@dio-crm/engine';
import { ObjectShape, columnFor, fieldColumns, quote, tableOf } from './crm-obj-names';
import { Condition, SortKey, conditionSql, orderBySql } from './crm-obj-filter';
import { dateParam, dateTimeParam } from './sql-params';

export interface Statement { text: string; params: Record<string, unknown> }
export interface RecordScope { companyId: number; actor: string }
export interface Page { limit: number; offset: number }
/** What a list adds to the company and access conditions: a view's filter and sort, and one reference field equal to a value. */
/** `ids` (F11-2): only these record ids (reference names of one page); an empty list matches nothing. */
export interface ListQuery { filter?: Condition; sort?: readonly SortKey[]; equals?: { field: string; value: string }; search?: { fields: readonly string[]; text: string }; ids?: readonly number[] }
/** LIKE pattern for a free-text search (F3-4): the text is matched literally (%, _ and [ escaped), anywhere in the value. */
export const likeOf = (text: string) => `%${text.replace(/[\\%_[]/g, c => `\\${c}`)}%`;
/** A statement stays small: an actor whose rules expand past this many values is refused. */
export const MAX_ACCESS_VALUES = 1000;
export class AccessTooWideError extends Error {
  readonly code = 'ACCESS_TOO_WIDE';
  constructor() { super('ACCESS_TOO_WIDE'); this.name = 'AccessTooWideError'; }
}
export const accessValueCount = (predicate: AccessPredicate) => (predicate.kind === 'anyOf' ? predicate.terms.reduce((n, t) => n + t.values.length, 0) : 0);
export function assertAccessWidth(predicate: AccessPredicate): void {
  if (accessValueCount(predicate) > MAX_ACCESS_VALUES) throw new AccessTooWideError();
}
/** Owner and unit ids are compared exactly (case-sensitive), as the engine compares them, whatever the database collation. */
export const EXACT = '"C"';

class Params {
  private next = 0;
  readonly values: Record<string, unknown> = {};
  constructor(fixed: Record<string, unknown>) { Object.assign(this.values, fixed); }
  add(value: unknown): string { const name = `p${this.next++}`; this.values[name] = value; return `@${name}`; }
}

function fieldOf(object: ObjectShape, key: string) {
  const field = object.fields.find(f => f.key === key);
  if (!field) throw new Error(`CRM_OBJ_UNKNOWN_FIELD ${key.slice(0, 100)}`);
  return field;
}

/** The access predicate as a condition. 'none' is `1 = 0`; callers skip the query for it anyway. */
function accessCondition(predicate: AccessPredicate, object: ObjectShape, params: Params): string {
  if (predicate.kind === 'all') return '1 = 1';
  if (predicate.kind === 'none') return '1 = 0';
  assertAccessWidth(predicate);
  const parts = predicate.terms.filter(t => t.values.length > 0)
    .map(t => `${quote(columnFor(object, fieldOf(object, t.field)))} COLLATE ${EXACT} IN (${t.values.map(v => params.add(String(v))).join(', ')})`);
  return parts.length ? `(${parts.join(' OR ')})` : '1 = 0';
}

/** "id" and one column per field, each field's column once. */
export function selectList(object: ObjectShape): string {
  const columns = ['id', ...new Set(object.fields.map(f => columnFor(object, f)))];
  return columns.map(quote).join(', ');
}

/** Dates and date-times travel with an explicit SQL type (DATE, TIMESTAMPTZ); see sql-params.ts. */
function toParam(object: ObjectShape, key: string, value: RecordValue): unknown {
  const type = fieldOf(object, key).type;
  if (type === 'datetime') return dateTimeParam(value === null ? null : String(value));
  if (type === 'date') return dateParam(value === null ? null : String(value));
  return value;
}

/** The company and access conditions always come first and are ANDed with everything else: a filter can only narrow. */
function whereOf(object: ObjectShape, predicate: AccessPredicate, query: ListQuery, params: Params): string[] {
  const where = [accessCondition(predicate, object, params)];
  if (query.equals) where.push(`${quote(columnFor(object, fieldOf(object, query.equals.field)))} COLLATE ${EXACT} = ${params.add(String(query.equals.value))}`);
  if (query.ids) where.push(query.ids.length ? `"id" IN (${query.ids.map(id => params.add(id)).join(', ')})` : '1 = 0');
  if (query.filter) where.push(conditionSql(query.filter, object, params));
  if (query.search) {
    const like = params.add(likeOf(query.search.text));
    const cols = query.search.fields.map(f => `${quote(columnFor(object, fieldOf(object, f)))} ILIKE ${like} ESCAPE '\\'`);
    where.push(cols.length ? `(${cols.join(' OR ')})` : '1 = 0');
  }
  return where;
}

/** F17-4: the company, access and filter conditions of an object alone, for an aggregate statement built elsewhere. */
export function scopedWhere(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, query: ListQuery = {}): Statement {
  const params = new Params({ company: scope.companyId });
  const where = whereOf(object, predicate, { ...query, sort: undefined }, params);
  return { text: `"company_id" = @company AND ${where.join(' AND ')}`, params: params.values };
}

/** Rows per value of one field (F3-4 status counts), under the same company, access, view and search conditions as a list. */
export function countStatement(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, field: string, query: ListQuery = {}): Statement {
  const params = new Params({ company: scope.companyId });
  const col = quote(columnFor(object, fieldOf(object, field)));
  const where = whereOf(object, predicate, { ...query, sort: undefined }, params);
  return { text: `SELECT ${col} AS "value", COUNT(*) AS "n" FROM ${quote(tableOf(object))} WHERE "company_id" = @company AND ${where.join(' AND ')} GROUP BY ${col}`, params: params.values };
}

export function listStatement(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, page: Page, query: ListQuery = {}): Statement {
  const params = new Params({ company: scope.companyId, offset: page.offset, limit: page.limit });
  const where = whereOf(object, predicate, query, params);
  const text = `SELECT ${selectList(object)} FROM ${quote(tableOf(object))} WHERE "company_id" = @company AND ${where.join(' AND ')}
ORDER BY ${orderBySql(query.sort ?? [], object)} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;
  return { text, params: params.values };
}

export function getStatement(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number, lock: boolean): Statement {
  const params = new Params({ company: scope.companyId, id });
  const where = accessCondition(predicate, object, params);
  const text = `SELECT ${selectList(object)} FROM ${quote(tableOf(object))} WHERE "id" = @id AND "company_id" = @company AND ${where}${lock ? ' FOR UPDATE' : ''}`;
  return { text, params: params.values };
}

function writable(object: ObjectShape, values: Record<string, RecordValue>): [string, RecordValue][] {
  const own = new Set(fieldColumns(object.fields).map(f => f.key));
  return Object.entries(values).map(([key, value]) => {
    if (!own.has(fieldOf(object, key).key)) throw new Error(`CRM_OBJ_NOT_WRITABLE ${key}`);
    return [key, value];
  });
}

export function insertStatement(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>, at: Date): Statement {
  const params = new Params({ company: scope.companyId, at: dateTimeParam(at), by: scope.actor });
  const columns = ['"company_id"', '"created_at"', '"created_by"', '"updated_at"', '"updated_by"'];
  const slots = ['@company', '@at', '@by', '@at', '@by'];
  for (const [key, value] of writable(object, values)) {
    columns.push(quote(columnFor(object, fieldOf(object, key))));
    slots.push(params.add(toParam(object, key, value)));
  }
  const text = `INSERT INTO ${quote(tableOf(object))} (${columns.join(', ')}) VALUES (${slots.join(', ')}) RETURNING "id"`;
  return { text, params: params.values };
}

export function updateStatement(object: ObjectShape, scope: RecordScope, id: number, values: Record<string, RecordValue>, at: Date): Statement {
  const params = new Params({ company: scope.companyId, id, at: dateTimeParam(at), by: scope.actor });
  const sets = writable(object, values).map(([key, value]) => `${quote(columnFor(object, fieldOf(object, key)))} = ${params.add(toParam(object, key, value))}`);
  sets.push('"updated_at" = @at', '"updated_by" = @by');
  const text = `UPDATE ${quote(tableOf(object))} SET ${sets.join(', ')} WHERE "id" = @id AND "company_id" = @company`;
  return { text, params: params.values };
}

/** F11: one row of `object` whose reference `field` holds `id`, in the company, whatever the actor's access (a hidden child still blocks a delete). */
export function referencedStatement(object: ObjectShape, scope: RecordScope, field: string, id: number): Statement {
  const params = new Params({ company: scope.companyId, ref: String(id) });
  const col = quote(columnFor(object, fieldOf(object, field)));
  return { text: `SELECT "id" FROM ${quote(tableOf(object))} WHERE "company_id" = @company AND ${col} COLLATE ${EXACT} = @ref LIMIT 1`, params: params.values };
}

/** F16-3: the sum of `field` (0 when no row) and the number of rows of the company whose reference `via` is `id`; no access condition. */
export function totalStatement(object: ObjectShape, scope: RecordScope, via: string, id: number, field?: string): Statement {
  const params = new Params({ company: scope.companyId, ref: String(id) });
  const ref = quote(columnFor(object, fieldOf(object, via)));
  const sum = field ? `COALESCE(SUM(${quote(columnFor(object, fieldOf(object, field)))}), 0)` : '0';
  return { text: `SELECT ${sum} AS "total", COUNT(*) AS "n" FROM ${quote(tableOf(object))} WHERE "company_id" = @company AND ${ref} COLLATE ${EXACT} = @ref`, params: params.values };
}

/** F17-2: rows of the company (any access) whose `fields` hold these values, an empty value matching an empty one; not `except`. */
export function sameStatement(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>, except?: number): Statement {
  const params = new Params({ company: scope.companyId });
  const where = Object.entries(values).map(([key, value]) => {
    const field = fieldOf(object, key), col = quote(columnFor(object, field));
    if (value === null || value === undefined || value === '') return field.type === 'text' ? `(${col} IS NULL OR ${col} = '')` : `${col} IS NULL`;
    return `${col}${field.type === 'text' || field.type === 'enum' || field.type === 'reference' ? ` COLLATE ${EXACT}` : ''} = ${params.add(toParam(object, key, value))}`;
  });
  if (except !== undefined) where.push(`"id" <> ${params.add(except)}`);
  return { text: `SELECT COUNT(*) AS "n" FROM ${quote(tableOf(object))} WHERE "company_id" = @company AND ${where.join(' AND ')}`, params: params.values };
}

/** F11: deletes one row of the company; the engine API has locked and checked it first. */
export function deleteStatement(object: ObjectShape, scope: RecordScope, id: number): Statement {
  return { text: `DELETE FROM ${quote(tableOf(object))} WHERE "id" = @id AND "company_id" = @company`, params: { company: scope.companyId, id } };
}
