// F16-4: the child rows of one record saved together (object.json `lines`, e.g. a contract's payment plans). One
// transaction: the parent is locked and must be editable (no open approval request); each removed row is deleted, each
// row with an id is updated and each row without one is created, with the same checks as a single delete, update or create
// (grants, row access, workflow, rules, references); the via reference is set to the parent and the number field to the
// row's place. Any refusal rolls every row back and names the row (`row`, from 0; removed rows as `removed`).
import { matchesPredicate, validateWrite } from '@dio-crm/engine';
import type { RecordError, RecordValue } from '@dio-crm/engine';
import { StaleVersionError } from '../../database/crm-meta-published';
import { trimAccessValues } from './access-values';
import { assertNotPending } from './engine-approval-request';
import { prepareDelete, removeInTx } from './engine-delete';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { prepareRollups } from './engine-rollups';
import { checkCreate, insertInTx, updateInTx } from './engine-writes';

const ID = /^[1-9][0-9]{0,14}$/;
const MAX_ROWS = 100;
export interface LinesBody { rows: { id?: string; values: Record<string, unknown> }[]; removed: string[] }
export interface LinesAnswer { object: string; parent: string; created: number; updated: number; removed: number }

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function bodyOf(raw: unknown): LinesBody {
  const bad = () => new EngineApiError(400, 'INVALID_LINES');
  if (!isPlain(raw) || !Array.isArray(raw.rows) || (raw.removed !== undefined && !Array.isArray(raw.removed))) throw bad();
  const removed = ((raw.removed ?? []) as unknown[]).map(String);
  if (raw.rows.length + removed.length > MAX_ROWS || removed.some(id => !ID.test(id))) throw bad();
  const rows = raw.rows.map(r => {
    if (!isPlain(r) || !isPlain(r.values) || (r.id !== undefined && !ID.test(String(r.id)))) throw bad();
    return { ...(r.id !== undefined ? { id: String(r.id) } : {}), values: r.values };
  });
  const ids = [...rows.flatMap(r => (r.id ? [r.id] : [])), ...removed];
  if (new Set(ids).size !== ids.length) throw bad();
  return { rows, removed };
}

/** Runs `work`; a refusal names the row it belongs to. */
async function atRow<T>(where: Record<string, number>, work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (!(error instanceof EngineApiError)) throw error;
    const errors = (error.errors.length ? error.errors : [{ code: error.code } as RecordError]).map(e => ({ ...e, ...where }) as RecordError);
    throw new EngineApiError(error.status, error.code, errors);
  }
}

export async function saveLines(records: EngineRecords, caller: Caller, parentKey: string, parentId: number, childKey: string, raw: unknown): Promise<LinesAnswer> {
  const parent = await records.open(caller, parentKey, 'edit');
  const def = parent.current.model.object(parentKey)?.object.lines?.find(l => l.object === childKey);
  if (!def) throw new EngineApiError(404, 'LINES_NOT_FOUND');
  const body = bodyOf(raw);
  // Only what the body needs is opened: a user who may not delete can still add rows.
  const creating = body.rows.some(r => !r.id), updating = body.rows.some(r => r.id);
  const forCreate = creating ? await records.open(caller, childKey, 'create') : undefined;
  const forEdit = updating ? await records.open(caller, childKey, 'edit') : undefined;
  const forDelete = body.removed.length ? await prepareDelete(records, caller, childKey) : undefined;
  const rollups = await prepareRollups(parent.current, childKey);
  // F17-2: the parent's `copy` fields go onto every row (read here for the checks; the parent is locked again below).
  const seen = def.copy?.length ? await records.store.get(parent.shape, parent.scope, parent.predicate, parentId) : undefined;
  if (def.copy?.length && (!seen || !matchesPredicate(parent.predicate, seen.values))) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  const copied = Object.fromEntries((def.copy ?? []).map(k => [k, seen!.values[k] ?? null]));
  const fixed = (i: number): Record<string, unknown> => ({ ...copied, [def.via]: String(parentId), ...(def.numberField ? { [def.numberField]: i + 1 } : {}) });
  // The checks that need no lock, row by row: a create's values, an update's valid fields.
  const planned: ({ kind: 'create'; values: Record<string, RecordValue> } | { kind: 'update'; id: number; values: Record<string, RecordValue> })[] = [];
  for (const [i, r] of body.rows.entries()) {
    const values = { ...r.values, ...fixed(i) };
    if (!r.id) { planned.push({ kind: 'create', values: await atRow({ row: i }, () => checkCreate(records, caller, forCreate!, childKey, values)) }); continue; }
    const valid = validateWrite(forEdit!.current.model, childKey, values, 'update', forEdit!.access);
    if (!valid.ok) throw new EngineApiError(400, 'INVALID_RECORD', valid.errors.map(e => ({ ...e, row: i }) as RecordError));
    planned.push({ kind: 'update', id: Number(r.id), values: trimAccessValues(forEdit!.rules, valid.values) });
  }
  if (!records.store.transact) throw new EngineApiError(503, 'OBJECT_TABLE_UNAVAILABLE');
  const answer: LinesAnswer = { object: childKey, parent: String(parentId), created: 0, updated: 0, removed: 0 };
  return records.store.transact(records.now(), async tx => {
    const locked = await tx.getForUpdate(parent.shape, parent.scope, parent.predicate, parentId);
    if (!locked || !matchesPredicate(parent.predicate, locked.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    await assertNotPending(parent.shape, parent.scope, tx, parentId);
    // A row of another record is not this record's line, whoever may see it.
    const mine = async (opened: { shape: any; scope: any }, id: number) => {
      const row = await tx.getForUpdate(opened.shape, opened.scope, { kind: 'all' }, id);
      if (!row || String(row.values[def.via] ?? '') !== String(parentId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    };
    for (const [i, id] of body.removed.entries()) {
      await atRow({ removed: i }, async () => { await mine(forDelete!.opened, Number(id)); await removeInTx(forDelete!, Number(id), tx); });
      answer.removed++;
    }
    for (const [i, step] of planned.entries()) {
      if (step.kind === 'create') await atRow({ row: i }, () => insertInTx(records, caller, forCreate!, childKey, step.values, tx, rollups));
      else await atRow({ row: i }, async () => { await mine(forEdit!, step.id); await updateInTx(records, caller, forEdit!, childKey, step.id, step.values, tx, undefined, rollups); });
      answer[step.kind === 'create' ? 'created' : 'updated']++;
    }
    return answer;
  }, parent.current.check).catch(error => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; });
}
