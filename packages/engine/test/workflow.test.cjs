// Workflow enforcement, the pure part (F4-2): create starts in the start state, update may not change the state,
// an action runs only on a transition from the current state whose guard holds; a workflow that is off changes nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { activeWorkflow, flowCreateBody, flowUpdateValues, transitionFor, transitionLanded, actionSetsState, flowStepSources, flowCreatedState } = require('../dist');

const set = to => [{ kind: 'update-self', key: 'done', values: { status: { from: 'value', value: to } } }];
const eq = s => ({ op: 'eq', field: 'status', value: s });
function model(enabled = true, extra = {}) {
  const workflow = { enabled, entity: 'lead', startState: 'NEW', states: ['NEW', 'OPEN', 'DONE', 'OUT'], transitions: [
    { from: 'NEW', to: 'OPEN', actionKey: 'open', guard: eq('NEW') },
    { from: 'OPEN', to: 'DONE', actionKey: 'finish', guard: { op: 'not', arg: { op: 'isEmpty', field: 'keyman' } } },
    { from: 'NEW', to: 'OUT', actionKey: 'exclude', guard: eq('NEW') },
    { from: 'OPEN', to: 'OUT', actionKey: 'exclude', guard: eq('OPEN') },
  ] };
  const fields = { status: { key: 'status' }, state: { key: 'status' }, keyman: { key: 'keyman' }, name: { key: 'name' } };
  const object = { object: { key: 'lead' }, workflow, ...extra };
  return { object: k => (k === 'lead' ? object : undefined), field: (o, f) => (o === 'lead' ? fields[f] : undefined) };
}

test('a workflow that is off or missing changes nothing', () => {
  for (const m of [model(false), model(true, { workflow: undefined })]) {
    assert.equal(activeWorkflow(m, 'lead'), undefined);
    assert.deepEqual(flowCreateBody(m, 'lead', { status: 'DONE' }), { ok: true, body: { status: 'DONE' } });
    assert.deepEqual(flowUpdateValues(m, 'lead', { status: 'DONE' }, { status: 'NEW' }), { ok: true, values: { status: 'DONE' } });
    assert.deepEqual(transitionFor(m, 'lead', { key: 'any', steps: set('DONE') }, { status: 'NEW' }), { ok: true });
  }
});

test('create: an empty or missing state starts at the start state; another state is refused, also through an alias', () => {
  const m = model();
  assert.deepEqual(flowCreateBody(m, 'lead', { name: 'a' }), { ok: true, body: { name: 'a', status: 'NEW' } });
  assert.deepEqual(flowCreateBody(m, 'lead', { name: 'a', status: '' }), { ok: true, body: { name: 'a', status: 'NEW' } });
  assert.deepEqual(flowCreateBody(m, 'lead', { status: 'NEW' }), { ok: true, body: { status: 'NEW' } });
  assert.deepEqual(flowCreateBody(m, 'lead', { status: 'OPEN' }), { ok: false, errors: [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: 'status' }] });
  assert.equal(flowCreateBody(m, 'lead', { state: 'DONE' }).ok, false);
  assert.deepEqual(flowCreateBody(m, 'lead', [1]), { ok: true, body: [1] });
});

test('update: a different state is refused; the same state (a form sending every field) is dropped', () => {
  const m = model();
  assert.deepEqual(flowUpdateValues(m, 'lead', { status: 'OPEN', name: 'x' }, { status: 'NEW' }), { ok: false, errors: [{ code: 'STATE_CHANGE_NEEDS_ACTION', field: 'status' }] });
  assert.deepEqual(flowUpdateValues(m, 'lead', { status: null }, { status: 'NEW' }).ok, false);
  assert.deepEqual(flowUpdateValues(m, 'lead', { status: 'NEW', name: 'x' }, { status: 'NEW' }), { ok: true, values: { name: 'x' } });
  assert.deepEqual(flowUpdateValues(m, 'lead', { name: 'x' }, { status: 'NEW' }), { ok: true, values: { name: 'x' } });
});

test('actions: from-state and guard pick the transition; one action on several transitions picks by the current state', () => {
  const m = model();
  assert.deepEqual(transitionFor(m, 'lead', { key: 'open', steps: set('OPEN') }, { status: 'NEW' }), { ok: true, transition: model().object('lead').workflow.transitions[0] });
  assert.deepEqual(transitionFor(m, 'lead', { key: 'open', steps: set('OPEN') }, { status: 'OPEN' }), { ok: false, code: 'TRANSITION_NOT_ALLOWED' });
  assert.deepEqual(transitionFor(m, 'lead', { key: 'finish', steps: set('DONE') }, { status: 'OPEN', keyman: null }), { ok: false, code: 'TRANSITION_NOT_ALLOWED' });
  assert.equal(transitionFor(m, 'lead', { key: 'finish', steps: set('DONE') }, { status: 'OPEN', keyman: 'K' }).transition.to, 'DONE');
  assert.equal(transitionFor(m, 'lead', { key: 'exclude', steps: set('OUT') }, { status: 'NEW' }).transition.from, 'NEW');
  assert.equal(transitionFor(m, 'lead', { key: 'exclude', steps: set('OUT') }, { status: 'OPEN' }).transition.from, 'OPEN');
  assert.deepEqual(transitionFor(m, 'lead', { key: 'exclude', steps: set('OUT') }, { status: 'DONE' }), { ok: false, code: 'TRANSITION_NOT_ALLOWED' });
});

test('actions on no transition: allowed when they leave the state alone, refused when they set it', () => {
  const m = model();
  assert.deepEqual(transitionFor(m, 'lead', { key: 'note', steps: [{ kind: 'create', key: 'a', object: 'activity', values: {} }] }, { status: 'NEW' }), { ok: true });
  assert.deepEqual(transitionFor(m, 'lead', { key: 'jump', steps: set('DONE') }, { status: 'NEW' }), { ok: false, code: 'ACTION_NOT_IN_WORKFLOW' });
  assert.equal(actionSetsState(m, 'lead', { steps: set('X') }), true);
  assert.equal(actionSetsState(m, 'lead', { steps: [] }), false);
  // `state` is an alias of the state field: writing it is writing the state.
  const viaAlias = [{ kind: 'update-self', key: 'done', values: { state: { from: 'value', value: 'DONE' } } }];
  assert.equal(actionSetsState(m, 'lead', { steps: viaAlias }), true);
  assert.deepEqual(transitionFor(m, 'lead', { key: 'jump', steps: viaAlias }, { status: 'NEW' }), { ok: false, code: 'ACTION_NOT_IN_WORKFLOW' });
});

test('after the steps the state must be the transition target', () => {
  const t = { from: 'NEW', to: 'OPEN' };
  assert.equal(transitionLanded(t, { status: 'OPEN' }), true);
  assert.equal(transitionLanded(t, { status: 'DONE' }), false);
  assert.equal(transitionLanded(undefined, { status: 'DONE' }), true);
});

test('create steps of actions: no state source gets the start state; the made record must start there', () => {
  const m = model();
  assert.deepEqual(flowStepSources(m, 'lead', { name: { from: 'value', value: 'a' } }), { name: { from: 'value', value: 'a' }, status: { from: 'value', value: 'NEW' } });
  const own = { state: { from: 'value', value: 'DONE' } };
  assert.equal(flowStepSources(m, 'lead', own), own);
  assert.equal(flowCreatedState(m, 'lead', { status: 'NEW' }), true);
  assert.equal(flowCreatedState(m, 'lead', { status: 'DONE' }), false);
  const off = model(false);
  assert.deepEqual(flowStepSources(off, 'lead', {}), {});
  assert.equal(flowCreatedState(off, 'lead', { status: 'DONE' }), true);
});

test('available actions: condition and, under a workflow, a transition from the current state (F4-4)', () => {
  const { actionAvailable } = require('../dist');
  const yes = { op: 'not', arg: { op: 'isEmpty', field: 'status' } };
  const m = model();
  assert.equal(actionAvailable(m, 'lead', { key: 'open', condition: yes, steps: set('OPEN') }, { status: 'NEW' }), true);
  assert.equal(actionAvailable(m, 'lead', { key: 'open', condition: yes, steps: set('OPEN') }, { status: 'OPEN' }), false);
  assert.equal(actionAvailable(m, 'lead', { key: 'open', condition: { op: 'eq', field: 'status', value: 'X' }, steps: set('OPEN') }, { status: 'NEW' }), false);
  assert.equal(actionAvailable(model(false), 'lead', { key: 'open', condition: yes, steps: set('OPEN') }, { status: 'OPEN' }), true);
});
