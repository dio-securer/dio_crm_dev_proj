// Likely duplicates after a save (F10-5, docs/framework/design/F10-lead.md §6, decision 6): for each of the object's
// `duplicateKeys` whose fields all have a value, how many other records of the company have the same values. Counts only,
// over every row of the company (no names, so nothing the actor may not read is shown). A notice: the save stands.
import type { RecordValue } from '@dio-crm/engine';
import type { Condition } from '../../database/crm-obj-filter';
import type { EngineRecords } from './engine-records';

export interface Duplicate { key: string[]; count: number }
type Opened = Awaited<ReturnType<EngineRecords['open']>>;

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

export async function duplicatesOf(records: EngineRecords, opened: Opened, objectKey: string, values: Record<string, RecordValue>): Promise<Duplicate[]> {
  const keys = opened.current.model.object(objectKey)?.object.duplicateKeys ?? [];
  const out: Duplicate[] = [];
  for (const key of keys) {
    if (key.some(k => blank(values[k]))) continue;
    const filter: Condition = { op: 'all', args: key.map(k => ({ op: 'eq', field: k, value: values[k] })) };
    const rows = await records.store.count(opened.shape, opened.scope, { kind: 'all' }, key[0], { filter });
    // The saved record has these values too: it is not its own duplicate.
    const count = rows.reduce((n, r) => n + r.count, 0) - 1;
    if (count > 0) out.push({ key, count });
  }
  return out;
}
