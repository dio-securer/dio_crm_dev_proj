// F16-3: totals over child records (rollup fields). Pure. The engine API asks which parents a child write touches and
// works the totals out in the same transaction (backend engine-rollups.ts); nobody writes a rollup field directly.
import type { FieldDef, Rollup } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import type { RecordValue } from './types';

/** One rollup field of a parent that totals rows of a child object. */
export interface RollupOver { parent: string; field: string; rollup: Rollup }

export const rollupFieldKeys = (fields: readonly FieldDef[]): string[] => fields.filter(f => f.rollup && !f.deprecated).map(f => f.key);

/** Every live rollup field, in any object, that totals rows of `childKey`. */
export function rollupsOver(model: RuntimeModel, childKey: string): RollupOver[] {
  const out: RollupOver[] = [];
  for (const parent of model.objectKeys()) {
    for (const f of model.object(parent)?.object.fields ?? []) {
      if (f.rollup && !f.deprecated && f.rollup.object === childKey) out.push({ parent, field: f.key, rollup: f.rollup });
    }
  }
  return out;
}

const idOf = (v: RecordValue | undefined): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[1-9][0-9]{0,17}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

/**
 * The parent records whose totals a child write changes: for each rollup over the child, the parent the row pointed at
 * before and the one it points at after (both, when the reference moved). `before` is undefined on create, `after` on delete.
 */
export function touchedParents(over: readonly RollupOver[], before: Record<string, RecordValue> | undefined, after: Record<string, RecordValue> | undefined): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const r of over) {
    for (const values of [before, after]) {
      const id = idOf(values?.[r.rollup.via]);
      if (id === undefined) continue;
      if (!out.has(r.parent)) out.set(r.parent, new Set());
      out.get(r.parent)!.add(id);
    }
  }
  return out;
}
