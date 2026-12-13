// Create and update of engine records (F2-4, F3-6): the write checks of the engine, then one transaction in which every
// reference value is confirmed to point at a record the actor can see (the target's read grant, row access and company,
// as a get would) before the row is written. On update only the reference fields that change are confirmed again.
import { conditionHolds, flowCreateBody, flowUpdateValues, matchesPredicate, parentMismatches, readableValues, ruleErrors, rulesOf, ruleWriteRefusals, unusedFields, validateWrite, withOwnerDefault } from '@dio-crm/engine';
import type { RecordError, RecordValue, RuntimeModel } from '@dio-crm/engine';
import { StaleVersionError } from '../../database/crm-meta-published';
import type { RecordTx, StoredRecord } from '../../database/crm-obj-store';
import { trimAccessValues } from './access-values';
import { assertNotPending } from './engine-approval-request';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { confirmUsers } from './engine-user-check';
import { duplicatesOf } from './engine-duplicates';
import { PreparedRollups, prepareRollups, refreshRollups } from './engine-rollups';
import type { Duplicate } from './engine-duplicates';

const ID = /^[1-9][0-9]{0,17}$/;

/** 400 RULE_REFUSED when an admin rule (F7) refuses this write; each error names the field and the rule. */
function refuseByRules(model: RuntimeModel, objectKey: string, before: Record<string, unknown>, after: Record<string, unknown>, changed: string[], companyCode: string | undefined): void {
  // F13-3: a rule cannot require a field the caller's company does not use (the field is not on its screens).
  const unused = unusedFields(model, objectKey, companyCode);
  const refused = ruleWriteRefusals(rulesOf(model, objectKey), before, after, changed).filter(r => r.effect !== 'required' || !unused.has(r.field));
  if (refused.length) throw new EngineApiError(400, 'RULE_REFUSED', ruleErrors(refused));
}
/** 400 INVALID_RECORD (PARENT_MISMATCH) when a linked choice (F10-2) is not under the value of the field above it. */
function refuseUnlinked(model: RuntimeModel, objectKey: string, after: Record<string, unknown>, changed: string[]): void {
  const errors = parentMismatches(model, objectKey, after, changed);
  if (errors.length) throw new EngineApiError(400, 'INVALID_RECORD', errors);
}
const stale = (error: unknown): never => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; };

/** Refuses (400 NOT_FOUND per field) every reference value in `values` whose target the actor cannot see. */
export async function confirmReferences(records: EngineRecords, caller: Caller, model: RuntimeModel, objectKey: string, values: Record<string, RecordValue>, tx: RecordTx): Promise<void> {
  const errors: RecordError[] = [];
  for (const [key, value] of Object.entries(values)) {
    const field = model.field(objectKey, key);
    if (field?.type !== 'reference' || !field.referenceObject || value === null || value === undefined) continue;
    const target = await records.open(caller, field.referenceObject, 'read').catch(() => undefined);
    const found = target && ID.test(String(value)) ? await tx.getForUpdate(target.shape, target.scope, target.predicate, Number(value)) : undefined;
    if (!target || !found || !matchesPredicate(target.predicate, found.values)) errors.push({ code: 'NOT_FOUND', field: field.key });
    // F16-5: the record must also meet the field's condition (e.g. an order only on an approved, open contract).
    else if (field.referenceFilter && !conditionHolds(field.referenceFilter as any, found.values)) errors.push({ code: 'NOT_ALLOWED', field: field.key });
  }
  if (errors.length) throw new EngineApiError(400, 'INVALID_RECORD', errors);
}

export function transact<T>(records: EngineRecords, work: (tx: RecordTx) => Promise<T>, check: unknown): Promise<T> {
  if (!records.store.transact) throw new EngineApiError(503, 'OBJECT_TABLE_UNAVAILABLE');
  return records.store.transact(records.now(), work, check as any).catch(stale);
}

type Opened = Awaited<ReturnType<EngineRecords['open']>>;

/** F17-2: 409 DUPLICATE_RECORD when another row of the company holds the same values as `saved` in a `uniqueKeys` group. */
async function refuseSame(opened: Opened, objectKey: string, saved: StoredRecord, tx: RecordTx): Promise<void> {
  for (const group of opened.current.model.object(objectKey)?.object.uniqueKeys ?? []) {
    if (!tx.same) return;
    const values = Object.fromEntries(group.map(k => [k, saved.values[k] ?? null]));
    if (await tx.same(opened.shape, opened.scope, values, Number(saved.id)) > 0) throw new EngineApiError(409, 'DUPLICATE_RECORD', group.map(field => ({ code: 'DUPLICATE', field }) as RecordError));
  }
}

/** The checks of a create that need no lock (F16-4 splits them from the write): the values to insert. */
export async function checkCreate(records: EngineRecords, caller: Caller, opened: Opened, objectKey: string, body: unknown): Promise<Record<string, RecordValue>> {
  const { current, rules, predicate, access, caller: secure } = opened;
  // An active workflow (F4-2): a new record starts in the start state; another state is refused.
  const flow = flowCreateBody(current.model, objectKey, body);
  if (!flow.ok) throw new EngineApiError(400, 'STATE_CHANGE_NEEDS_ACTION', flow.errors);
  const checked = validateWrite(current.model, objectKey, flow.body, 'create', access, { code: caller.companyCode });
  if (!checked.ok) throw new EngineApiError(400, 'INVALID_RECORD', checked.errors);
  const values = withOwnerDefault(rules, secure.actor, trimAccessValues(rules, checked.values));
  // F7: the admin rules; on create the values sent stand for "before" (a locked field cannot be given a value).
  refuseByRules(current.model, objectKey, values, values, Object.keys(values).filter(k => values[k] !== null), caller.companyCode);
  refuseUnlinked(current.model, objectKey, values, Object.keys(values));
  // The new row must be one the actor can see: nobody creates rows for others or outside their access.
  if (!matchesPredicate(predicate, values)) throw new EngineApiError(403, 'ACCESS_DENIED');
  await confirmUsers(records.people, current.model, objectKey, caller.companyId, checked.values);
  return values;
}

/** The write of a checked create inside a transaction: references confirmed, the row inserted, parent totals worked out. */
export async function insertInTx(records: EngineRecords, caller: Caller, opened: Opened, objectKey: string, values: Record<string, RecordValue>, tx: RecordTx, rollups: PreparedRollups): Promise<StoredRecord> {
  await confirmReferences(records, caller, opened.current.model, objectKey, values, tx);
  const made = await tx.insert(opened.shape, opened.scope, values);
  await refuseSame(opened, objectKey, made, tx);
  await refreshRollups(rollups, opened.scope, undefined, made.values, tx);
  return made;
}

export async function createRecord(records: EngineRecords, caller: Caller, objectKey: string, body: unknown): Promise<StoredRecord> {
  const opened = await records.open(caller, objectKey, 'create');
  const values = await checkCreate(records, caller, opened, objectKey, body);
  const rollups = await prepareRollups(opened.current, objectKey);
  const saved = await transact(records, async tx => {
    const made = await insertInTx(records, caller, opened, objectKey, values, tx, rollups);
    return { stored: made.values, record: { id: made.id, values: readableValues(made.values, opened.access) } };
  }, opened.current.check);
  return withDuplicates(saved.record, await duplicatesOf(records, opened, objectKey, saved.stored));
}

/** F10-5: the save's answer, with `duplicates` when there are likely ones. */
const withDuplicates = (record: StoredRecord, found: Duplicate[]): StoredRecord & { duplicates?: Duplicate[] } => (found.length ? { ...record, duplicates: found } : record);

/** One update inside a transaction: the locked row, the workflow, access before and after, rules, links, references, users. */
export async function updateInTx(records: EngineRecords, caller: Caller, opened: Opened, objectKey: string, id: number, sent: Record<string, RecordValue>, tx: RecordTx,
  keep?: (stored: Record<string, RecordValue>) => void, rollups?: PreparedRollups): Promise<StoredRecord> {
  const { current, shape, scope, predicate, access } = opened;
  const row = await tx.getForUpdate(shape, scope, predicate, id);
  if (!row || !matchesPredicate(predicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  // F5-3: a record waiting for approval is locked against every change until the request closes.
  await assertNotPending(shape, scope, tx, id);
  // An active workflow (F4-2): the state changes only through a transition's action, checked against the locked row.
  const flow = flowUpdateValues(current.model, objectKey, sent, row.values);
  if (!flow.ok) throw new EngineApiError(400, 'STATE_CHANGE_NEEDS_ACTION', flow.errors);
  const values = flow.values;
  // The changed row must stay inside the actor's access: a row cannot be handed out of it.
  if (!matchesPredicate(predicate, { ...row.values, ...values })) throw new EngineApiError(403, 'ACCESS_DENIED');
  const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => row.values[k] !== v));
  // F7: the admin rules against the locked row: read-only on the values before, required on the values after.
  refuseByRules(current.model, objectKey, row.values, { ...row.values, ...values }, Object.keys(changed), caller.companyCode);
  refuseUnlinked(current.model, objectKey, { ...row.values, ...values }, Object.keys(changed));
  await confirmReferences(records, caller, current.model, objectKey, changed, tx);
  await confirmUsers(records.people, current.model, objectKey, caller.companyId, changed);
  const updated = await tx.update(shape, scope, row, values);
  await refuseSame(opened, objectKey, updated, tx);
  if (rollups) await refreshRollups(rollups, scope, row.values, updated.values, tx);
  keep?.(updated.values);
  return { id: updated.id, values: readableValues(updated.values, access) };
}

export async function updateRecord(records: EngineRecords, caller: Caller, objectKey: string, id: number, body: unknown): Promise<StoredRecord> {
  const opened = await records.open(caller, objectKey, 'edit');
  const valid = validateWrite(opened.current.model, objectKey, body, 'update', opened.access);
  if (!valid.ok) throw new EngineApiError(400, 'INVALID_RECORD', valid.errors);
  const sent = trimAccessValues(opened.rules, valid.values);
  let stored: Record<string, RecordValue> = {};
  const rollups = await prepareRollups(opened.current, objectKey);
  const record = await transact(records, tx => updateInTx(records, caller, opened, objectKey, id, sent, tx, v => { stored = v; }, rollups), opened.current.check);
  return withDuplicates(record, await duplicatesOf(records, opened, objectKey, stored));
}
