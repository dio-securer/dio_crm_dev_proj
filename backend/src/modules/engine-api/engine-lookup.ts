// Record names (F11-2): the picker's lookup by name and the names of the records a page points at. Both go through the
// caller's object grant, field access and row access of the referenced object: a record the caller cannot read has no name.
import { matchesPredicate, titleFieldOf, titleText } from '@dio-crm/engine';
import type { FieldAccessOf, RuntimeModel } from '@dio-crm/engine';
import type { StoredRecord } from '../../database/crm-obj-store';
import type { Condition } from '../../database/crm-obj-filter';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError, REF_PREFIX } from './engine-records';

export const LOOKUP_LIMIT = 20;
const ID = /^[1-9][0-9]{0,14}$/;
export interface LookupHit { id: string; name: string | null }
/** Per reference field, per record id on the page: the record's name ('' when it has none), or null when the caller cannot read it. */
export type RecordLabels = Record<string, Record<string, string | null>>;

/** Up to 20 records whose name holds `q` (all when empty), optionally only those whose reference `ref.<field>` is a value. */
export async function lookupRecords(records: EngineRecords, caller: Caller, objectKey: string, query: Record<string, unknown>): Promise<{ object: string; items: LookupHit[] }> {
  const { current, shape, scope, predicate, access } = await records.open(caller, objectKey);
  const title = titleFieldOf(current.model, objectKey);
  if (!title || (access && !access(title).read)) throw new EngineApiError(400, 'NO_TITLE_FIELD');
  const q = query.q === undefined ? '' : typeof query.q === 'string' ? query.q.trim() : undefined;
  if (q === undefined || q.length > 100) throw new EngineApiError(400, 'BAD_SEARCH');
  const refs = Object.keys(query).filter(k => k.startsWith(REF_PREFIX));
  if (refs.length > 1 || Object.keys(query).some(k => k !== 'q' && k !== 'for' && !k.startsWith(REF_PREFIX))) throw new EngineApiError(400, 'BAD_FILTER');
  // F16-5: `for=<object>.<field>`: the picker of that reference field offers only the records its referenceFilter allows.
  const filter = query.for === undefined ? undefined : pickerFilter(current.model, objectKey, query.for);
  let equals: { field: string; value: string } | undefined;
  for (const name of refs) {
    const field = current.model.field(objectKey, name.slice(REF_PREFIX.length)), value = query[name];
    if (!field || field.type !== 'reference' || (access && !access(field.key).read) || typeof value !== 'string' || !ID.test(value)) throw new EngineApiError(400, 'BAD_FILTER');
    equals = { field: field.key, value };
  }
  // F16-5: the object's lookup fields (an item code, a model) are searched too, where the caller may read them.
  const searched = [title, ...(current.model.object(objectKey)?.object.lookupFields ?? []).filter(f => !access || access(f).read)];
  const rows = await records.store.list(shape, scope, predicate, { limit: LOOKUP_LIMIT, offset: 0 }, {
    sort: [{ field: title, direction: 'ASC' }], ...(q ? { search: { fields: searched, text: q } } : {}), ...(equals ? { equals } : {}), ...(filter ? { filter } : {}),
  });
  return { object: shape.key, items: rows.filter(r => matchesPredicate(predicate, r.values)).map(r => ({ id: r.id, name: titleText(r.values[title]) })) };
}

/** The referenceFilter of the reference field `for` names (`<object>.<field>`), which must point at `objectKey`; 400 BAD_FILTER otherwise. */
function pickerFilter(model: RuntimeModel, objectKey: string, raw: unknown): Condition | undefined {
  const [object, name, extra] = typeof raw === 'string' ? raw.split('.') : [];
  const field = object && name && extra === undefined ? model.field(object, name) : undefined;
  if (!field || field.type !== 'reference' || field.referenceObject !== objectKey) throw new EngineApiError(400, 'BAD_FILTER');
  return field.referenceFilter as Condition | undefined;
}

/** The names of the records `rows` point at through the reference fields the caller may read; one read per referenced object. */
export async function referenceLabels(records: EngineRecords, caller: Caller, model: RuntimeModel, objectKey: string, rows: readonly StoredRecord[], access: FieldAccessOf | undefined): Promise<RecordLabels> {
  const wanted = new Map<string, { fields: string[]; ids: Set<string> }>();
  for (const f of model.object(objectKey)?.object.fields ?? []) {
    if (f.type !== 'reference' || !f.referenceObject || f.deprecated || (access && !access(f.key).read) || !titleFieldOf(model, f.referenceObject)) continue;
    const ids = rows.map(r => r.values[f.key]).filter(v => v !== null && v !== undefined && ID.test(String(v))).map(String);
    if (!ids.length) continue;
    const entry = wanted.get(f.referenceObject) ?? { fields: [], ids: new Set<string>() };
    entry.fields.push(f.key);
    ids.forEach(id => entry.ids.add(id));
    wanted.set(f.referenceObject, entry);
  }
  const labels: RecordLabels = {};
  for (const [object, { fields, ids }] of wanted) {
    const names = await namesOf(records, caller, object, [...ids]);
    for (const key of fields) {
      const own: Record<string, string | null> = {};
      for (const r of rows) { const v = r.values[key]; if (v !== null && v !== undefined && ids.has(String(v))) own[String(v)] = names.get(String(v)) ?? null; }
      labels[key] = own;
    }
  }
  return labels;
}

/** Names of the given records of one object that the caller can read; any other id is left out. */
async function namesOf(records: EngineRecords, caller: Caller, objectKey: string, ids: string[]): Promise<Map<string, string>> {
  const opened = await records.open(caller, objectKey).catch(() => undefined);
  const title = opened && titleFieldOf(opened.current.model, objectKey);
  if (!opened || !title || (opened.access && !opened.access(title).read)) return new Map();
  const found = await records.store.list(opened.shape, opened.scope, opened.predicate, { limit: ids.length, offset: 0 }, { ids: ids.map(Number) });
  return new Map(found.filter(r => matchesPredicate(opened.predicate, r.values)).map(r => [r.id, titleText(r.values[title]) ?? '']));
}
