// Engine actions on records (F3-6, docs/framework/design/F3-conversion.md). The action runs only for an actor who has
// its permission (a permission set's `actions` grant; without security settings, the token's permission), may read and
// edit the record, and may create every object a step creates. All steps run in one transaction: the record is read
// with an update lock and the action's condition is checked again there, so the same action cannot run twice at once.
// Under an active workflow (F4-2) the transition (from-state and guard) is checked there too, after the lock.
import { actionAvailable, actionFeatureOn, canAction, checkActionInputs, conditionHolds, engineAction, flowCreatedState, flowStepSources, fromInput, matchesPredicate, readableValues, selfFieldsRead, stepValues, transitionFor, transitionLanded, withOwnerDefault } from '@dio-crm/engine';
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
  // The action's feature must be on (features.json); a feature that is off or missing closes the action.
  if (!actionFeatureOn(self.current.model, action)) throw new EngineApiError(403, 'ACTION_DISABLED');
  const actor = self.caller.actor;
  const allowed = actor.grants ? canAction(actor.grants, action.permission) : actor.permissions.includes(action.permission);
  if (!allowed) throw new EngineApiError(403, 'ACTION_DENIED');
  const checked = checkActionInputs(action, body);
  if (!checked.ok) throw new EngineApiError(400, 'INVALID_ACTION_INPUT', checked.errors.map(e => ({ code: e.code as any, field: e.input })));
  // A step that copies a field of the record needs read access to that field: the action must not copy what the actor cannot see.
  if (self.access && selfFieldsRead(action).some(f => !self.access!(f).read)) throw new EngineApiError(403, 'ACTION_DENIED');
  // A record id the user typed is checked like a get of that object (read grant, row access, company) inside the transaction.
  const refs = new Map<string, Awaited<ReturnType<EngineRecords['open']>>>();
  const refOpen = async (object: string) => { if (!refs.has(object)) refs.set(object, await records.open(caller, object, 'read')); return refs.get(object)!; };
  for (const input of action.inputs ?? []) if (input.type === 'reference' && input.referenceObject) await refOpen(input.referenceObject).catch(() => { throw new EngineApiError(403, 'ACTION_DENIED'); });
  // Each object a step creates is opened like a create (object grant, row access, field access) before anything is written.
  const targets = new Map<string, Awaited<ReturnType<EngineRecords['open']>>>();
  for (const step of action.steps ?? []) if (step.kind === 'create' && !targets.has(step.object)) targets.set(step.object, await records.open(caller, step.object, 'create'));
  if (!records.store.transact) throw new EngineApiError(503, 'ACTIONS_UNAVAILABLE');

  return records.store.transact(records.now(), async tx => {
    const before = await tx.getForUpdate(self.shape, self.scope, self.predicate, id);
    if (!before || !matchesPredicate(self.predicate, before.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    if (!conditionHolds(action.condition, before.values)) throw new EngineApiError(409, 'ACTION_CONDITION');
    // An active workflow (F4-2): the action must sit on a transition from the locked row's state whose guard holds.
    const flow = transitionFor(self.current.model, objectKey, action, before.values);
    if (!flow.ok) throw new EngineApiError(400, flow.code);
    const visible = async (object: string, value: unknown, input: string) => {
      const r = await refOpen(object).catch(() => undefined);
      const found = r && /^[1-9][0-9]{0,17}$/.test(String(value)) ? await tx.getForUpdate(r.shape, r.scope, r.predicate, Number(value)) : undefined;
      if (!r || !found || !matchesPredicate(r.predicate, found.values)) throw new EngineApiError(400, 'INVALID_ACTION_INPUT', [{ code: 'NOT_FOUND' as any, field: input }]);
    };
    for (const input of action.inputs ?? []) {
      const v = checked.inputs[input.key];
      if (input.type === 'reference' && input.referenceObject && v !== null) await visible(input.referenceObject, v, input.key);
    }
    // Any reference field a step fills from an input (also a text input) must point at a record the actor can see.
    const typedRefs = async (object: string, sources: Record<string, any>, values: Record<string, RecordValue>) => {
      for (const [name, src] of Object.entries(sources)) {
        const field = self.current.model.field(object, name);
        if (field?.type === 'reference' && field.referenceObject && values[field.key] != null && fromInput(src, checked.inputs)) await visible(field.referenceObject, values[field.key], src.input);
      }
    };
    const steps = new Map<string, string | null>();
    let current = before;
    for (const step of action.steps ?? []) {
      const ctx = { self: current.values, selfId: current.id, steps, inputs: checked.inputs };
      if (step.kind === 'create') {
        const t = targets.get(step.object)!;
        const skip = step.onlyIfEmpty !== undefined && checked.inputs[step.onlyIfEmpty] !== null;
        if (skip) { steps.set(step.key, null); continue; }
        // A created record of an object whose workflow is on starts in its start state (F4-2), as a create would.
        const sources = flowStepSources(t.current.model, step.object, step.values);
        const made = stepValues(t.current.model, step.object, sources, ctx, 'create', t.access);
        if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
        if (!flowCreatedState(t.current.model, step.object, made.values)) throw new EngineApiError(400, 'STATE_CHANGE_NEEDS_ACTION', [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: 'status' }]);
        await typedRefs(step.object, step.values, made.values);
        const values = withOwnerDefault(t.rules, t.caller.actor, trimAccessValues(t.rules, made.values));
        if (!matchesPredicate(t.predicate, values)) throw new EngineApiError(403, 'ACCESS_DENIED');
        steps.set(step.key, (await tx.insert(t.shape, t.scope, values)).id);
      } else {
        const made = stepValues(self.current.model, objectKey, step.values, ctx, 'update', self.access);
        if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
        await typedRefs(objectKey, step.values, made.values);
        const values = trimAccessValues(self.rules, made.values);
        if (!matchesPredicate(self.predicate, { ...current.values, ...values })) throw new EngineApiError(403, 'ACCESS_DENIED');
        current = await tx.update(self.shape, self.scope, current, values);
      }
    }
    if (!transitionLanded(flow.transition, current.values)) throw new EngineApiError(400, 'TRANSITION_NOT_ALLOWED');
    return { id: current.id, values: readableValues(current.values, self.access), created: Object.fromEntries(steps) };
  }, self.current.check).catch(error => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; });
}

/**
 * The engine actions the caller may run on a record now (F4-4): the actions the screen offers them (permission, feature),
 * on a record they can see and edit, whose condition holds and, under an active workflow, whose transition starts at the
 * record's state. The run checks everything again; this list only decides which buttons the screen shows.
 */
export async function availableEngineActions(records: EngineRecords, caller: Caller, objectKey: string, id: number): Promise<{ id: string; actions: string[] }> {
  const { current, shape, scope, predicate } = await records.open(caller, objectKey);
  const row = await records.store.get(shape, scope, predicate, id);
  if (!row || !matchesPredicate(predicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  const editable = await records.open(caller, objectKey, 'edit').then(() => true, () => false);
  if (!editable) return { id: row.id, actions: [] };
  const offered = (await records.ui(caller, objectKey, 'en-US')).actions.map(a => a.key);
  const actions = offered.filter(key => { const a = engineAction(current.model, objectKey, key); return !!a && actionAvailable(current.model, objectKey, a, row.values); });
  return { id: row.id, actions };
}
