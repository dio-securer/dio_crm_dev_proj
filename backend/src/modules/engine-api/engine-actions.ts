// Engine actions on records (F3-6, docs/framework/design/F3-conversion.md). The action runs only for an actor who has
// its permission (a permission set's `actions` grant; without security settings, the token's permission), may read and
// edit the record, and may create every object a step creates. All steps run in one transaction: the record is read
// with an update lock and the action's condition is checked again there, so the same action cannot run twice at once.
import { canAction, checkActionInputs, conditionHolds, engineAction, matchesPredicate, readableValues, stepValues, withOwnerDefault } from '@dio-crm/engine';
import type { RecordValue } from '@dio-crm/engine';
import { trimAccessValues } from './access-values';
import { StaleVersionError } from '../../database/crm-meta-published';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export interface ActionAnswer { id: string; values: Record<string, RecordValue>; created: Record<string, string | null> }

export async function runEngineAction(records: EngineRecords, caller: Caller, objectKey: string, id: number, actionKey: string, body: unknown): Promise<ActionAnswer> {
  const self = await records.open(caller, objectKey, 'edit');
  const action = engineAction(self.current.model, objectKey, actionKey);
  if (!action) throw new EngineApiError(404, 'ACTION_NOT_FOUND');
  const actor = self.caller.actor;
  const allowed = actor.grants ? canAction(actor.grants, action.permission) : actor.permissions.includes(action.permission);
  if (!allowed) throw new EngineApiError(403, 'ACTION_DENIED');
  const checked = checkActionInputs(action, body);
  if (!checked.ok) throw new EngineApiError(400, 'INVALID_ACTION_INPUT', checked.errors.map(e => ({ code: e.code as any, field: e.input })));
  // Each object a step creates is opened like a create (object grant, row access, field access) before anything is written.
  const targets = new Map<string, Awaited<ReturnType<EngineRecords['open']>>>();
  for (const step of action.steps ?? []) if (step.kind === 'create' && !targets.has(step.object)) targets.set(step.object, await records.open(caller, step.object, 'create'));
  if (!records.store.transact) throw new EngineApiError(503, 'ACTIONS_UNAVAILABLE');

  return records.store.transact(records.now(), async tx => {
    const before = await tx.getForUpdate(self.shape, self.scope, self.predicate, id);
    if (!before || !matchesPredicate(self.predicate, before.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    if (!conditionHolds(action.condition, before.values)) throw new EngineApiError(409, 'ACTION_CONDITION');
    const steps = new Map<string, string | null>();
    let current = before;
    for (const step of action.steps ?? []) {
      const ctx = { self: current.values, selfId: current.id, steps, inputs: checked.inputs };
      if (step.kind === 'create') {
        const t = targets.get(step.object)!;
        const skip = step.onlyIfEmpty !== undefined && checked.inputs[step.onlyIfEmpty] !== null;
        if (skip) { steps.set(step.key, null); continue; }
        const made = stepValues(t.current.model, step.object, step.values, ctx, 'create', t.access);
        if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
        const values = withOwnerDefault(t.rules, t.caller.actor, trimAccessValues(t.rules, made.values));
        if (!matchesPredicate(t.predicate, values)) throw new EngineApiError(403, 'ACCESS_DENIED');
        steps.set(step.key, (await tx.insert(t.shape, t.scope, values)).id);
      } else {
        const made = stepValues(self.current.model, objectKey, step.values, ctx, 'update', self.access);
        if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
        const values = trimAccessValues(self.rules, made.values);
        if (!matchesPredicate(self.predicate, { ...current.values, ...values })) throw new EngineApiError(403, 'ACCESS_DENIED');
        current = await tx.update(self.shape, self.scope, current, values);
      }
    }
    return { id: current.id, values: readableValues(current.values, self.access), created: Object.fromEntries(steps) };
  }, self.current.check).catch(error => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; });
}
