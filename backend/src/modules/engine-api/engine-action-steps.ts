// The two halves of an engine action (F3-6, split for F5-3): `prepareAction` does every check that needs no lock (permission,
// feature, inputs, field and object access) and `runActionSteps` runs the steps inside the caller's transaction on the
// locked row. A direct action runs both at once; an action under approval prepares as the requester, and at the last
// approval prepares again as the requester and runs the steps then (engine-approval-decide.ts).
import { actionFeatureOn, canAction, checkActionInputs, engineAction, flowCreatedState, flowStepSources, fromInput, matchesPredicate, readableValues, ruleErrors, rulesOf, ruleWriteRefusals, selfFieldsRead, stepValues, transitionLanded, withOwnerDefault } from '@dio-crm/engine';
import type { ActionInputs, RecordValue, Transition } from '@dio-crm/engine';
import type { RecordTx, StoredRecord } from '../../database/crm-obj-store';
import { trimAccessValues } from './access-values';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { PreparedRollups, prepareRollups, refreshRollups } from './engine-rollups';

export interface ActionAnswer { id: string; values: Record<string, RecordValue>; created: Record<string, string | null> }
type Opened = Awaited<ReturnType<EngineRecords['open']>>;
export interface PreparedAction {
  records: EngineRecords; caller: Caller; objectKey: string; self: Opened;
  action: NonNullable<ReturnType<typeof engineAction>>; inputs: ActionInputs;
  refOpen(object: string): Promise<Opened>; targets: Map<string, Opened>;
  /** F16-3: the rollups over the record's object and over each object a step creates. */
  rollups: Map<string, PreparedRollups>;
}

export async function prepareAction(records: EngineRecords, caller: Caller, objectKey: string, actionKey: string, body: unknown): Promise<PreparedAction> {
  const self = await records.open(caller, objectKey, 'edit');
  const action = engineAction(self.current.model, objectKey, actionKey);
  if (!action) throw new EngineApiError(404, 'ACTION_NOT_FOUND');
  // The action's feature must be on (features.json); a feature that is off or missing closes the action.
  if (!actionFeatureOn(self.current.model, action, caller.companyCode)) throw new EngineApiError(403, 'ACTION_DISABLED');
  const actor = self.caller.actor;
  const allowed = actor.grants ? canAction(actor.grants, action.permission) : actor.permissions.includes(action.permission);
  if (!allowed) throw new EngineApiError(403, 'ACTION_DENIED');
  const model = self.current.model;
  const checked = checkActionInputs(action, body, group => model.codeValues(group).filter(c => c.active).map(c => c.code));
  if (!checked.ok) throw new EngineApiError(400, 'INVALID_ACTION_INPUT', checked.errors.map(e => ({ code: e.code as any, field: e.input })));
  // A step that copies a field of the record needs read access to that field: the action must not copy what the actor cannot see.
  if (self.access && selfFieldsRead(action).some(f => !self.access!(f).read)) throw new EngineApiError(403, 'ACTION_DENIED');
  // A record id the user typed is checked like a get of that object (read grant, row access, company) inside the transaction.
  const refs = new Map<string, Opened>();
  const refOpen = async (object: string) => { if (!refs.has(object)) refs.set(object, await records.open(caller, object, 'read')); return refs.get(object)!; };
  for (const input of action.inputs ?? []) if (input.type === 'reference' && input.referenceObject) await refOpen(input.referenceObject).catch(() => { throw new EngineApiError(403, 'ACTION_DENIED'); });
  // Each object a step creates is opened like a create (object grant, row access, field access) before anything is written.
  const targets = new Map<string, Opened>();
  for (const step of action.steps ?? []) if (step.kind === 'create' && !targets.has(step.object)) targets.set(step.object, await records.open(caller, step.object, 'create'));
  if (!records.store.transact) throw new EngineApiError(503, 'ACTIONS_UNAVAILABLE');
  const rollups = new Map<string, PreparedRollups>();
  for (const key of [objectKey, ...targets.keys()]) if (!rollups.has(key)) rollups.set(key, await prepareRollups(self.current, key));
  return { records, caller, objectKey, self, action, inputs: checked.inputs, refOpen, targets, rollups };
}

/**
 * The steps on the locked row `before`, in the caller's transaction. With `dryRun` nothing is written: the typed reference
 * inputs are confirmed and every update-self step's values are checked (so a request for approval reports what the run would
 * refuse); create steps are checked when they run at the last approval.
 */
export async function runActionSteps(p: PreparedAction, tx: RecordTx, before: StoredRecord, transition: Transition | undefined, dryRun = false): Promise<ActionAnswer> {
  const { self, action, inputs, objectKey } = p;
  const visible = async (object: string, value: unknown, input: string) => {
    const r = await p.refOpen(object).catch(() => undefined);
    const found = r && /^[1-9][0-9]{0,17}$/.test(String(value)) ? await tx.getForUpdate(r.shape, r.scope, r.predicate, Number(value)) : undefined;
    if (!r || !found || !matchesPredicate(r.predicate, found.values)) throw new EngineApiError(400, 'INVALID_ACTION_INPUT', [{ code: 'NOT_FOUND' as any, field: input }]);
    return found;
  };
  for (const input of action.inputs ?? []) {
    const v = inputs[input.key];
    if (input.type !== 'reference' || !input.referenceObject || v === null) continue;
    const found = await visible(input.referenceObject, v, input.key);
    // F11-1: the record must lie under what the other input picked (e.g. a contact of the chosen account).
    const within = input.within, parent = within ? inputs[within.input] : undefined;
    if (within && (parent === null || parent === undefined || String(found.values[within.field] ?? '') !== String(parent)))
      throw new EngineApiError(400, 'INVALID_ACTION_INPUT', [{ code: 'NOT_IN_PARENT' as any, field: input.key }]);
  }
  // Any reference field a step fills from an input (also a text input) must point at a record the actor can see.
  const typedRefs = async (object: string, sources: Record<string, any>, values: Record<string, RecordValue>) => {
    for (const [name, src] of Object.entries(sources)) {
      const field = self.current.model.field(object, name);
      if (field?.type === 'reference' && field.referenceObject && values[field.key] != null && fromInput(src, inputs)) await visible(field.referenceObject, values[field.key], src.input);
    }
  };
  const steps = new Map<string, string | null>();
  let current = before;
  for (const step of action.steps ?? []) {
    const ctx = { self: current.values, selfId: current.id, steps, inputs };
    if (step.kind === 'create') {
      if (dryRun) continue;
      const t = p.targets.get(step.object)!;
      const skip = (step.onlyIfEmpty !== undefined && inputs[step.onlyIfEmpty] !== null) || (step.skipIf !== undefined && inputs[step.skipIf] === true);
      if (skip) { steps.set(step.key, null); continue; }
      // A created record of an object whose workflow is on starts in its start state (F4-2), as a create would.
      const sources = flowStepSources(t.current.model, step.object, step.values);
      const made = stepValues(t.current.model, step.object, sources, ctx, 'create', t.access);
      if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
      if (!flowCreatedState(t.current.model, step.object, made.values)) throw new EngineApiError(400, 'STATE_CHANGE_NEEDS_ACTION', [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: 'status' }]);
      await typedRefs(step.object, step.values, made.values);
      const values = withOwnerDefault(t.rules, t.caller.actor, trimAccessValues(t.rules, made.values));
      if (!matchesPredicate(t.predicate, values)) throw new EngineApiError(403, 'ACCESS_DENIED');
      const inserted = await tx.insert(t.shape, t.scope, values);
      steps.set(step.key, inserted.id);
      // F16-3: a created child changes its parent's totals; when that parent is this record, read it again.
      const touched = await refreshRollups(p.rollups.get(step.object)!, t.scope, undefined, inserted.values, tx);
      if (touched.some(x => x.object === objectKey && String(x.id) === current.id)) current = (await tx.getForUpdate(self.shape, self.scope, { kind: 'all' }, Number(current.id))) ?? current;
    } else {
      const made = stepValues(self.current.model, objectKey, step.values, ctx, 'update', self.access);
      if (!made.ok) throw new EngineApiError(400, 'INVALID_RECORD', made.errors);
      await typedRefs(objectKey, step.values, made.values);
      const values = trimAccessValues(self.rules, made.values);
      if (!matchesPredicate(self.predicate, { ...current.values, ...values })) throw new EngineApiError(403, 'ACCESS_DENIED');
      // F10-6: a field a rule makes required on the values after the step must be filled (e.g. the key person's surname
      // from the key person meeting on). Rule read-only marks do not apply: a step fills what the screen shows read-only.
      const required = ruleWriteRefusals(rulesOf(self.current.model, objectKey), current.values, { ...current.values, ...values }, []);
      if (required.length) throw new EngineApiError(400, 'RULE_REFUSED', ruleErrors(required));
      if (dryRun) current = { id: current.id, values: { ...current.values, ...values } };
      else {
        const was = current.values;
        current = await tx.update(self.shape, self.scope, current, values);
        await refreshRollups(p.rollups.get(objectKey)!, self.scope, was, current.values, tx);
      }
    }
  }
  if (!dryRun && !transitionLanded(transition, current.values)) throw new EngineApiError(400, 'TRANSITION_NOT_ALLOWED');
  return { id: current.id, values: readableValues((dryRun ? before : current).values, self.access), created: Object.fromEntries(steps) };
}
