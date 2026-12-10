// Delete of an engine record (F11): the object's delete grant, the row inside the actor's access, no open approval
// request, and no row of any object (whatever its access) still pointing at it through a reference field. One transaction.
import { matchesPredicate } from '@dio-crm/engine';
import type { RecordError, RuntimeModel } from '@dio-crm/engine';
import { StaleVersionError } from '../../database/crm-meta-published';
import type { ObjectShape } from '../../database/crm-obj-names';
import { assertNotPending } from './engine-approval-request';
import { prepareRollups, refreshRollups } from './engine-rollups';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

/** Every live reference field of the published model that points at `objectKey`. */
export function referencesTo(model: RuntimeModel, objectKey: string): { object: string; field: string }[] {
  const out: { object: string; field: string }[] = [];
  for (const { object: o } of model.bundle.objects) {
    for (const f of o.fields) if (f.type === 'reference' && f.referenceObject === objectKey && !f.deprecated) out.push({ object: o.key, field: f.key });
  }
  return out;
}

export async function deleteRecord(records: EngineRecords, caller: Caller, objectKey: string, id: number): Promise<{ id: string; deleted: true }> {
  const { current, shape, scope, predicate } = await records.open(caller, objectKey, 'delete');
  if (!records.store.transact) throw new EngineApiError(503, 'OBJECT_TABLE_UNAVAILABLE');
  // One after another: each shape may create its table on first use.
  const children: { object: string; field: string; shape: ObjectShape }[] = [];
  for (const r of referencesTo(current.model, shape.key)) children.push({ ...r, shape: await current.shape(r.object) });
  const rollups = await prepareRollups(current, objectKey);
  return records.store.transact(records.now(), async tx => {
    const row = await tx.getForUpdate(shape, scope, predicate, id);
    if (!row || !matchesPredicate(predicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    await assertNotPending(shape, scope, tx, id);
    const blocking: RecordError[] = [];
    for (const c of children) if (await tx.referenced(c.shape, scope, c.field, id)) blocking.push({ code: 'REFERENCED', field: `${c.object}.${c.field}` });
    if (blocking.length) throw new EngineApiError(409, 'RECORD_REFERENCED', blocking);
    await tx.remove(shape, scope, row);
    await refreshRollups(rollups, scope, row.values, undefined, tx);
    return { id: row.id, deleted: true as const };
  }, current.check).catch(error => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; });
}
