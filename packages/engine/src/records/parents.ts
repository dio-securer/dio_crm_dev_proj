// Linked choices (F10-2, docs/framework/design/F10-lead.md §3): an enum field with `dependsOn` takes only a code whose
// `parent` is the value of the field above. Checked on the values after the write, only for the pairs this write touches,
// so rows stored before the link stay as they are until someone changes them.
import type { RuntimeModel } from '../model';
import type { RecordError } from './types';

const blank = (v: unknown) => v === null || v === undefined || v === '';

/** PARENT_MISMATCH for every linked field whose value (after the write) is not a child of the value above it. */
export function parentMismatches(model: RuntimeModel, objectKey: string, after: Readonly<Record<string, unknown>>, changed: readonly string[]): RecordError[] {
  const object = model.object(objectKey);
  if (!object) return [];
  const out: RecordError[] = [];
  for (const f of object.object.fields) {
    if (f.type !== 'enum' || !f.dependsOn || !f.enumCodeGroup) continue;
    if (!changed.includes(f.key) && !changed.includes(f.dependsOn)) continue;
    const value = after[f.key];
    if (blank(value)) continue;
    const parent = model.codeValues(f.enumCodeGroup).find(c => c.code === value)?.parent;
    if (blank(after[f.dependsOn]) || parent !== after[f.dependsOn]) out.push({ code: 'PARENT_MISMATCH', field: f.key });
  }
  return out;
}
