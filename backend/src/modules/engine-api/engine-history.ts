// The change history of one record (F3-5): answered only when the caller can read the record, and only for fields the
// caller may read. The rows themselves are matched by physical column in crm-record-changes.ts.
import { matchesPredicate } from '@dio-crm/engine';
import type { RecordChange } from '../../database/crm-record-changes';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export async function readHistory(records: EngineRecords, caller: Caller, objectKey: string, id: number): Promise<{ id: string; changes: RecordChange[] }> {
  const { current, shape, scope, predicate, access } = await records.open(caller, objectKey);
  const found = await records.store.get(shape, scope, predicate, id);
  if (!found || !matchesPredicate(predicate, found.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  const fields = (current.model.object(objectKey)?.object.fields ?? []).filter(f => !access || access(f.key).read).map(f => f.key);
  return { id: found.id, changes: records.store.history ? await records.store.history(shape, scope, id, fields) : [] };
}
