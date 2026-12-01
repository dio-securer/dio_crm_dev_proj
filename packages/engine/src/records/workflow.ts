// Workflow enforcement (F4-2, docs/framework/design/F4-flow.md): the pure part. When an object's workflow.json is on,
// the state field (`status`, decision 1) changes only through an action attached to a transition: create starts in the
// start state, update may not change it, and an action runs only from a transition's `from` when its guard holds.
// A workflow that is off (or missing) changes nothing. The data layer calls these inside its transaction (backend).
import type { ActionValueSource, EngineAction, ObjectBundle } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import { conditionHolds } from './actions';
import type { RecordError, RecordValue } from './types';

export const STATE_FIELD = 'status';
export type Workflow = NonNullable<ObjectBundle['workflow']>;
export type Transition = Workflow['transitions'][number];

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const blank = (v: unknown) => v === undefined || v === null || v === '';

/** The object's workflow when it is on and the object has the state field; otherwise undefined (today's behaviour). */
export function activeWorkflow(model: RuntimeModel, objectKey: string): Workflow | undefined {
  const wf = model.object(objectKey)?.workflow;
  return wf && wf.enabled && model.field(objectKey, STATE_FIELD)?.key === STATE_FIELD ? wf : undefined;
}

/** The names in a write body that mean the state field (its key or an alias). */
function stateNames(model: RuntimeModel, objectKey: string, input: Record<string, unknown>): string[] {
  return Object.keys(input).filter(name => model.field(objectKey, name)?.key === STATE_FIELD);
}

/**
 * A create body under an active workflow: a state other than the start state is refused (STATE_CHANGE_NEEDS_ACTION);
 * an empty or missing state is filled with the start state. Without an active workflow the body is returned as it is.
 */
export function flowCreateBody(model: RuntimeModel, objectKey: string, input: unknown): { ok: true; body: unknown } | { ok: false; errors: RecordError[] } {
  const wf = activeWorkflow(model, objectKey);
  if (!wf || !isPlain(input)) return { ok: true, body: input };
  const names = stateNames(model, objectKey, input);
  const given = names.filter(n => !blank(input[n]));
  if (given.some(n => input[n] !== wf.startState)) return { ok: false, errors: [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: STATE_FIELD }] };
  const body: Record<string, unknown> = { ...input };
  for (const n of names) delete body[n];
  body[STATE_FIELD] = wf.startState;
  return { ok: true, body };
}

/**
 * Update values under an active workflow, checked against the locked row: a state that differs from the row's is refused;
 * a state equal to the row's (a form that sends every field) is dropped. Without an active workflow nothing changes.
 */
export function flowUpdateValues(model: RuntimeModel, objectKey: string, values: Record<string, RecordValue>, row: Readonly<Record<string, unknown>>):
  { ok: true; values: Record<string, RecordValue> } | { ok: false; errors: RecordError[] } {
  if (!activeWorkflow(model, objectKey) || !(STATE_FIELD in values)) return { ok: true, values };
  if (values[STATE_FIELD] !== row[STATE_FIELD]) return { ok: false, errors: [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: STATE_FIELD }] };
  const { [STATE_FIELD]: _same, ...rest } = values;
  return { ok: true, values: rest };
}

/** Whether an update-self step of the action writes the state field (by its key or an alias). */
export function actionSetsState(model: RuntimeModel, objectKey: string, action: Pick<EngineAction, 'steps'>): boolean {
  return (action.steps ?? []).some(s => s.kind === 'update-self' && Object.keys(s.values).some(n => model.field(objectKey, n)?.key === STATE_FIELD));
}

/**
 * The value sources of an action's create step into `objectKey` under an active workflow: without a state source the start
 * state is added, so the record starts there. Check the made values with `flowCreatedState` afterwards.
 */
export function flowStepSources(model: RuntimeModel, objectKey: string, sources: Record<string, ActionValueSource>): Record<string, ActionValueSource> {
  const wf = activeWorkflow(model, objectKey);
  if (!wf || Object.keys(sources).some(n => model.field(objectKey, n)?.key === STATE_FIELD)) return sources;
  return { ...sources, [STATE_FIELD]: { from: 'value', value: wf.startState } };
}

/** A record an action creates under an active workflow must start in the start state (an empty state was filled). */
export function flowCreatedState(model: RuntimeModel, objectKey: string, values: Readonly<Record<string, unknown>>): boolean {
  const wf = activeWorkflow(model, objectKey);
  return !wf || values[STATE_FIELD] === wf.startState;
}

export type TransitionCheck =
  | { ok: true; transition?: Transition }
  | { ok: false; code: 'TRANSITION_NOT_ALLOWED' | 'ACTION_NOT_IN_WORKFLOW' };

/**
 * The transition an action takes from the record's current values (call it on the locked row). Without an active workflow,
 * or for an action on no transition that leaves the state alone, there is none and the action runs as before. An action on
 * transitions runs only from a `from` equal to the current state whose guard holds; one action may sit on several
 * transitions (e.g. exclude from three states) and the current state picks the one.
 */
export function transitionFor(model: RuntimeModel, objectKey: string, action: Pick<EngineAction, 'key' | 'steps'>, values: Readonly<Record<string, unknown>>): TransitionCheck {
  const wf = activeWorkflow(model, objectKey);
  if (!wf) return { ok: true };
  const mine = wf.transitions.filter(t => t.actionKey === action.key);
  if (!mine.length) return actionSetsState(model, objectKey, action) ? { ok: false, code: 'ACTION_NOT_IN_WORKFLOW' } : { ok: true };
  const t = mine.find(x => x.from === values[STATE_FIELD] && conditionHolds(x.guard, values));
  return t ? { ok: true, transition: t } : { ok: false, code: 'TRANSITION_NOT_ALLOWED' };
}

/** After the steps ran: the state must be the transition's `to` (the load check W01 promises it; this is the last word). */
export function transitionLanded(transition: Transition | undefined, values: Readonly<Record<string, unknown>>): boolean {
  return !transition || values[STATE_FIELD] === transition.to;
}

/**
 * Whether an action may run on a record with these values (F4-4): its condition holds and, under an active workflow, it sits
 * on a transition from the current state whose guard holds. Permission and feature are the caller's part (uiForActor).
 */
export function actionAvailable(model: RuntimeModel, objectKey: string, action: Pick<EngineAction, 'key' | 'steps' | 'condition'>, values: Readonly<Record<string, unknown>>): boolean {
  return conditionHolds(action.condition, values) && transitionFor(model, objectKey, action, values).ok;
}
