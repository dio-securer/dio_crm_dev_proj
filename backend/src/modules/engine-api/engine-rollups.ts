// F16-3: totals over child records. Every write of a child row (create, update, delete, action step, lines) works the
// rollup fields of the parents it pointed at before and points at after out again, in the same transaction: the parent
// row is locked, the total is read over every child row of the company (whatever the actor may see: a total belongs to
// the record) and written through the store, so the parent's formulas and change log follow.
import { rollupsOver, touchedParents } from '@dio-crm/engine';
import type { RecordValue, RollupOver } from '@dio-crm/engine';
import type { ObjectShape } from '../../database/crm-obj-names';
import type { RecordScope } from '../../database/crm-obj-sql';
import type { RecordTx } from '../../database/crm-obj-store';
import type { Published } from './engine-records';

/** The rollups over one child object with the shapes they need, resolved before the transaction (a shape may make its table). */
export interface PreparedRollups { child: ObjectShape | undefined; over: RollupOver[]; parents: Map<string, ObjectShape> }

export async function prepareRollups(current: Pick<Published, 'model' | 'shape'>, childKey: string): Promise<PreparedRollups> {
  const over = rollupsOver(current.model, childKey);
  const parents = new Map<string, ObjectShape>();
  if (!over.length) return { child: undefined, over, parents };
  for (const r of over) if (!parents.has(r.parent)) parents.set(r.parent, await current.shape(r.parent));
  return { child: await current.shape(childKey), over, parents };
}

/** Works the totals out again; answers the parent rows it changed (object key and id). */
export async function refreshRollups(p: PreparedRollups, scope: RecordScope, before: Record<string, RecordValue> | undefined,
  after: Record<string, RecordValue> | undefined, tx: RecordTx): Promise<{ object: string; id: number }[]> {
  const changed: { object: string; id: number }[] = [];
  if (!p.child || !p.over.length) return changed;
  for (const [parentKey, ids] of touchedParents(p.over, before, after)) {
    const shape = p.parents.get(parentKey)!;
    // In id order, so two writes that touch the same parents lock them in the same order.
    for (const id of [...ids].sort((a, b) => a - b)) {
      const row = await tx.getForUpdate(shape, scope, { kind: 'all' }, id);
      if (!row) continue;
      const values: Record<string, RecordValue> = {};
      for (const r of p.over.filter(o => o.parent === parentKey)) {
        const t = await tx.total(p.child, scope, r.rollup.via, id, r.rollup.op === 'sum' ? r.rollup.field : undefined);
        const total = r.rollup.op === 'sum' ? t.sum : t.count;
        if (row.values[r.field] !== total) values[r.field] = total;
      }
      if (Object.keys(values).length) { await tx.update(shape, scope, row, values); changed.push({ object: parentKey, id }); }
    }
  }
  return changed;
}
