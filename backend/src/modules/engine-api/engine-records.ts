// The automatic API (F2-4): list / read / create / update of any object in the published metadata.
// Field checks and row access come from the engine; the store runs parameterised SQL inside the company and access condition.
// Closed by default: no rules means no rows and no create; a row outside the actor's access is "not found".
import type { PeopleSource } from '../../database/crm-people';
import type { OrgChart } from '@dio-crm/engine';
import type { RecordChange } from '../../database/crm-record-changes';
import { availableEngineActions, runEngineAction } from './engine-actions';
import { readHistory } from './engine-history';
import { createRecord, updateRecord } from './engine-writes';
import { deleteRecord } from './engine-delete';
import { saveLines } from './engine-lines';
import { referenceLabels, type RecordLabels } from './engine-lookup';
import { listQuery } from './engine-list-query';
import { accessPredicate, writeRules, buildUiModel, canAction, canObject, fieldAccessOf, isUiLocale, matchesPredicate, objectOffForCompany, readableValues, uiForActor, uiForCompany, secureActor } from '@dio-crm/engine';
import type { Actor, FieldAccessOf, ObjectAction, RecordError, RecordValue, RuntimeModel, AccessPredicate, UiModel } from '@dio-crm/engine';
import { PublishedCheck } from '../../database/crm-meta-published';
import { FilterError } from '../../database/crm-obj-filter';
import type { ObjectShape } from '../../database/crm-obj-schema';
import { MAX_ACCESS_VALUES, accessValueCount, type ListQuery, type Page, type RecordScope } from '../../database/crm-obj-sql';
import type { RecordTx, StoredRecord } from '../../database/crm-obj-store';

/** `companyCode` (F13-1) names the company in settings (menus, features, fields); absent in tokens issued before F13. */
export interface Caller { actor: Actor; companyId: number; companyCode?: string }
export interface Published {
  versionId: number;
  model: RuntimeModel;
  /** The object with its physical table and column names; makes the table complete on first use (503 when it cannot). */
  shape(objectKey: string): Promise<ObjectShape>;
  /** Given to every write: the version must still be the published one inside the write's transaction. */
  check?: PublishedCheck;
}
export interface PublishedSource { current(): Promise<Published | undefined> }
export interface RecordStore {
  list(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, page: Page, query?: ListQuery): Promise<StoredRecord[]>;
  get(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number): Promise<StoredRecord | undefined>;
  count(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, field: string, query?: ListQuery): Promise<{ value: unknown; count: number }[]>;
  insert(object: ObjectShape, scope: RecordScope, values: Record<string, RecordValue>, at: Date, check?: PublishedCheck): Promise<StoredRecord>;
  update(object: ObjectShape, scope: RecordScope, predicate: AccessPredicate, id: number,
    decide: (current: StoredRecord) => Record<string, RecordValue>, at: Date, check?: PublishedCheck): Promise<StoredRecord | undefined>;
  transact?<T>(at: Date, work: (tx: RecordTx) => Promise<T>, check?: PublishedCheck): Promise<T>;
  history?(object: ObjectShape, scope: RecordScope, id: number, fields: readonly string[]): Promise<RecordChange[]>;
}

export class EngineApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly errors: RecordError[] = []) { super(code); this.name = 'EngineApiError'; }
}


const ID = /^[1-9][0-9]{0,14}$/;
const COUNT = /^[0-9]{1,7}$/;
export const PAGE_MAX = 200;
export const PAGE_DEFAULT = 50;

function idOf(raw: string): number {
  if (!ID.test(raw)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  return Number(raw);
}

/** The settings of one object for the screens (F2-5), with what this actor may do. No rows and no access rules. */
/** `ownerChange` (F10-5): may change the owner of many records (`<object>.owner.change`). */
export interface UiAnswer extends UiModel { versionId: number; access: { read: boolean; create: boolean; edit: boolean; delete: boolean; ownerChange: boolean } }
export const REF_PREFIX = 'ref.';

export function pageOf(query: { limit?: unknown; offset?: unknown }, defaultLimit = PAGE_DEFAULT): Page {
  const num = (v: unknown, fallback: number) => {
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !COUNT.test(v)) throw new EngineApiError(400, 'BAD_PAGE');
    return Number(v);
  };
  const limit = num(query.limit, defaultLimit), offset = num(query.offset, 0);
  if (limit < 1 || limit > PAGE_MAX) throw new EngineApiError(400, 'BAD_PAGE');
  return { limit, offset };
}

/** Object permission (F2-7): closed by default once the actor carries grants; without grants only row access narrows. */
function needObject(actor: Actor, objectKey: string, action: ObjectAction): void {
  if (actor.grants && !canObject(actor.grants, objectKey, action)) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
}
/** F12-2: an object the published menu turns off for the caller's company is closed there, as an object without access. */
function needCompany(model: RuntimeModel, objectKey: string, companyCode: string | undefined): void {
  if (objectOffForCompany(model, objectKey, companyCode)) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
}
/** What leaves the API: only the fields the actor may read. */
const shaped = (record: StoredRecord, access: FieldAccessOf | undefined): StoredRecord => ({ id: record.id, values: readableValues(record.values, access) });
/** The caller with grants and hierarchy from the published settings (F2-7); the request never supplies them. */
const secured = (caller: Caller, model: RuntimeModel, chart?: OrgChart): Caller => ({ ...caller, actor: secureActor(caller.actor, model.bundle, caller.companyId, chart) });
/** F3-2: the company's last APPROVED org chart from the ERP import; undefined falls back to the metadata chart. */
export interface OrgChartSource { approved(companyId: number): Promise<OrgChart | undefined> }

export class EngineRecords {
  constructor(private readonly published: PublishedSource, readonly store: RecordStore, readonly now: () => Date = () => new Date(), readonly charts?: OrgChartSource, readonly people?: PeopleSource) {}

  /** Internal (engine-actions.ts, engine-history.ts): model, secured caller, shape and access of one object. */
  async open(given: Caller, objectKey: string, action: ObjectAction = 'read') {
    const current = await this.published.current();
    if (!current) throw new EngineApiError(503, 'NO_PUBLISHED_METADATA');
    const caller = secured(given, current.model, await this.charts?.approved(given.companyId));
    const object = current.model.object(objectKey);
    if (!object) throw new EngineApiError(404, 'OBJECT_NOT_FOUND');
    needCompany(current.model, object.object.key, caller.companyCode);
    needObject(caller.actor, object.object.key, 'read');
    if (action !== 'read') needObject(caller.actor, object.object.key, action);
    const access = fieldAccessOf(caller.actor.grants, object.object.key);
    const rules = current.model.rowAccess(objectKey);
    // F15-3: writes see only the rows of rules that are not read-only.
    const writePredicate = accessPredicate(writeRules(rules), caller.actor);
    const predicate = action === 'read' ? accessPredicate(rules, caller.actor) : writePredicate;
    // More ids than one statement can carry: refused rather than answered with a part of the rows.
    if (accessValueCount(predicate) > MAX_ACCESS_VALUES) throw new EngineApiError(403, 'ACCESS_TOO_WIDE');
    const shape = await current.shape(object.object.key);
    const scope: RecordScope = { companyId: caller.companyId, actor: caller.actor.userId };
    return { current, shape, rules, scope, predicate, writePredicate, access, caller };
  }

  /** Internal (F5-4 texts): the published model, without any access check. */
  async model() {
    const current = await this.published.current();
    if (!current) throw new EngineApiError(503, 'NO_PUBLISHED_METADATA');
    return current.model;
  }

  /** Internal (F5-3 cancel): the published model and one object's shape, without any access check. */
  async shapeOf(objectKey: string) {
    const current = await this.published.current();
    if (!current) throw new EngineApiError(503, 'NO_PUBLISHED_METADATA');
    if (!current.model.object(objectKey)) throw new EngineApiError(404, 'OBJECT_NOT_FOUND');
    return { current, shape: await current.shape(objectKey) };
  }

  /** F3-4: rows per value of one enum field the actor can read, under the same access, view and search as the list. */
  async counts(caller: Caller, objectKey: string, query: Record<string, unknown>) {
    const { current, shape, scope, predicate, access } = await this.open(caller, objectKey);
    const field = typeof query.field === 'string' ? current.model.field(objectKey, query.field) : undefined;
    if (!field || field.type !== 'enum' || (access && !access(field.key).read)) throw new EngineApiError(400, 'BAD_COUNT_FIELD');
    const { field: _f, ...rest } = query;
    const { more } = listQuery(current.model, objectKey, rest, access);
    try {
      const counts = await this.store.count(shape, scope, predicate, field.key, more);
      return { object: shape.key, versionId: current.versionId, field: field.key, counts, total: counts.reduce((n, c) => n + c.count, 0) };
    } catch (error) {
      if (error instanceof FilterError) throw new EngineApiError(400, 'BAD_VIEW');
      throw error;
    }
  }

  async list(caller: Caller, objectKey: string, query: Record<string, unknown>) {
    const { current, shape, scope, predicate, access } = await this.open(caller, objectKey);
    const { more, pageSize } = listQuery(current.model, objectKey, query, access);
    const page = pageOf(query, pageSize);
    try {
      // The SQL condition narrows; the engine confirms each row (exact comparison, whatever the database collation or padding).
      const items = (await this.store.list(shape, scope, predicate, page, more)).filter(r => matchesPredicate(predicate, r.values)).map(r => shaped(r, access));
      // F11-2: the names of the records the page points at, read once per referenced object.
      const labels = await referenceLabels(this, caller, current.model, objectKey, items, access);
      return { object: shape.key, versionId: current.versionId, items, ...page, ...(Object.keys(labels).length ? { labels } : {}) };
    } catch (error) {
      // A view whose filter cannot be turned into a query (a value of the wrong type) is a settings problem of that view.
      if (error instanceof FilterError) throw new EngineApiError(400, 'BAD_VIEW');
      throw error;
    }
  }

  /** The object's settings in one language, for the generic screens. Only the published version; no table is touched. */
  async ui(given: Caller, objectKey: string, locale: unknown): Promise<UiAnswer> {
    const current = await this.published.current();
    if (!current) throw new EngineApiError(503, 'NO_PUBLISHED_METADATA');
    const caller = secured(given, current.model, await this.charts?.approved(given.companyId));
    if (!isUiLocale(locale)) throw new EngineApiError(400, 'BAD_LOCALE');
    const built = buildUiModel(current.model, objectKey, locale);
    if (!built) throw new EngineApiError(404, 'OBJECT_NOT_FOUND');
    needCompany(current.model, built.object.key, caller.companyCode);
    const key = built.object.key, grants = caller.actor.grants;
    const ui = uiForCompany(uiForActor(built, caller.actor, current.model), current.model, caller.companyCode);
    const rules = current.model.rowAccess(objectKey), some = (r: typeof rules) => accessPredicate(r, caller.actor).kind !== 'none';
    const may = (a: ObjectAction) => some(a === 'read' ? rules : writeRules(rules)) && (!grants || canObject(grants, key, a));
    const changeOwner = `${key}.owner.change`, ownerChange = may('edit') && (grants ? canAction(grants, changeOwner) : caller.actor.permissions.includes(changeOwner));
    return { ...ui, versionId: current.versionId, access: { read: may('read'), create: may('read') && may('create'), edit: may('read') && may('edit'), delete: may('read') && may('delete'), ownerChange } };
  }

  /** `labels` (F11-2): the names of the records it points at, when it points at any. */
  /** `readOnly` (F15-3): seen only through read-only rules (no edit, delete or action). */
  async get(caller: Caller, objectKey: string, rawId: string): Promise<StoredRecord & { labels?: RecordLabels; readOnly?: true }> {
    const id = idOf(rawId);
    const { current, shape, scope, predicate, writePredicate, access } = await this.open(caller, objectKey);
    const found = await this.store.get(shape, scope, predicate, id);
    if (!found || !matchesPredicate(predicate, found.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const record = shaped(found, access), labels = await referenceLabels(this, caller, current.model, objectKey, [record], access);
    const ro = matchesPredicate(writePredicate, found.values) ? {} : { readOnly: true as const };
    return { ...record, ...(Object.keys(labels).length ? { labels } : {}), ...ro };
  }

  /** Field changes of a record the caller can read (F3-5), only of fields the caller may read; oldest first. */
  async history(caller: Caller, objectKey: string, rawId: string): Promise<{ id: string; changes: RecordChange[] }> {
    return readHistory(this, caller, objectKey, idOf(rawId));
  }

  /** Runs an engine action on a record (F3-6): every step in one transaction, or nothing. */
  async action(caller: Caller, objectKey: string, rawId: string, actionKey: string, body: unknown) {
    return runEngineAction(this, caller, objectKey, idOf(rawId), actionKey, body);
  }

  /** The engine actions the caller may run on the record in its current state (F4-4). */
  async available(caller: Caller, objectKey: string, rawId: string) {
    return availableEngineActions(this, caller, objectKey, idOf(rawId));
  }

  create(caller: Caller, objectKey: string, body: unknown): Promise<StoredRecord> {
    return createRecord(this, caller, objectKey, body);
  }

  async update(caller: Caller, objectKey: string, rawId: string, body: unknown): Promise<StoredRecord> {
    return updateRecord(this, caller, objectKey, idOf(rawId), body);
  }

  /** F16-4: saves the child rows of one record together (object.json `lines`). */
  async lines(caller: Caller, objectKey: string, rawId: string, childKey: string, body: unknown) {
    return saveLines(this, caller, objectKey, idOf(rawId), childKey, body);
  }

  /** F11: deletes a record the caller may delete; refused (409) while any row still points at it. */
  async remove(caller: Caller, objectKey: string, rawId: string): Promise<{ id: string; deleted: true }> {
    return deleteRecord(this, caller, objectKey, idOf(rawId));
  }
}
