// Workflow load-time checks (F4-1, docs/framework/design/F4-flow.md): W01..W05 on the fixture's lead workflow.
const { test } = require('node:test');
const { m, variant, obj, field, expectIssue, expectClean, assert } = require('./helpers.cjs');
const W = 'objects[lead]/workflow';
const codes = b => m.validateBundle(b).map(i => `${i.code} ${i.path}`);

test('the fixture workflow is clean, also when it is switched off', () => {
  expectClean(variant(() => {}));
  expectClean(variant(b => { obj(b, 'lead').workflow.enabled = false; }));
});

test('W01 a transition whose action does not move the state to its `to`', () => {
  expectIssue(variant(b => { obj(b, 'lead').actions.actions[1].steps[0].values.status.value = 'QUALIFIED'; }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#0]/actionKey`);
  expectIssue(variant(b => { delete obj(b, 'lead').actions.actions[1].steps; }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#0]/actionKey`);
  expectIssue(variant(b => { obj(b, 'lead').actions.actions[1].steps[0].values.status = { from: 'self', field: 'status' }; }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#0]/actionKey`);
  // The last update-self step that sets the state counts.
  expectIssue(variant(b => { const a = obj(b, 'lead').actions.actions[1]; a.steps.push({ kind: 'update-self', key: 'again', values: { status: { from: 'value', value: 'NEW' } } }); }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#0]/actionKey`);
  // One action on two transitions with different targets cannot satisfy both.
  expectIssue(variant(b => { obj(b, 'lead').workflow.transitions.push({ from: 'WORKING', to: 'NEW', actionKey: 'start', guard: { op: 'isEmpty', field: 'account' } }); }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#2]/actionKey`);
});

test('one action on several transitions with the same target is clean', () => {
  expectClean(variant(b => { obj(b, 'lead').workflow.transitions.push({ from: 'NEW', to: 'QUALIFIED', actionKey: 'qualify', guard: { op: 'isEmpty', field: 'account' } }); }));
});

test('W02 no enum field named status', () => {
  expectIssue(variant(b => { field(b, 'lead', 'status').key = 'stage'; obj(b, 'lead').object.fields.find(f => f.key === 'stage').key = 'status_x'; }), 'W02_WORKFLOW_NO_STATE_FIELD', `${W}/states`);
  const b = variant(b => { const f = field(b, 'lead', 'status'); f.type = 'text'; delete f.enumCodeGroup; });
  assert.ok(codes(b).includes(`W02_WORKFLOW_NO_STATE_FIELD ${W}/states`));
});

test('W03 the states differ from the codes of the state field', () => {
  const extra = expectIssue(variant(b => { b.codes.groups[1].values.push({ code: 'LOST', labelKey: 'code.lead_status.new', active: true, order: 9 }); }), 'W03_WORKFLOW_STATES_CODES', `${W}/states`);
  assert.match(extra.find(i => i.code === 'W03_WORKFLOW_STATES_CODES').message, /LOST/);
  expectIssue(variant(b => { b.codes.groups[1].values.pop(); }), 'W03_WORKFLOW_STATES_CODES', `${W}/states`);
});

test('W04 a state the start state cannot reach is a warning only', () => {
  const b = variant(b => {
    obj(b, 'lead').workflow.states.push('LOST');
    b.codes.groups[1].values.push({ code: 'LOST', labelKey: 'code.lead_status.new', active: true, order: 9 });
  });
  assert.deepEqual(m.validateBundle(b).map(i => `${i.severity} ${i.code} ${i.path}`), [`warning W04_WORKFLOW_UNREACHABLE ${W}/states[#3]`]);
});

test('W05 an action that sets the state but is on no transition', () => {
  expectIssue(variant(b => { obj(b, 'lead').workflow.transitions.pop(); }), 'W05_WORKFLOW_ACTION_OUTSIDE', 'objects[lead]/actions/actions[qualify]');
  // Without a workflow, an action may set the state (today's behaviour).
  expectClean(variant(b => { delete obj(b, 'lead').workflow; }));
});

test('W01 and W05 see the state field through an alias', () => {
  const aliased = b => { field(b, 'lead', 'status').aliases = ['stage']; };
  // Written through the alias, the transition action is clean.
  const viaAlias = variant(b => { aliased(b); const s = obj(b, 'lead').actions.actions[1].steps[0]; s.values = { stage: s.values.status }; });
  assert.deepEqual(codes(viaAlias), ['R09_ALIAS_USE objects[lead]/actions/actions[start]/steps[done]/values/stage']);
  expectIssue(variant(b => { aliased(b); obj(b, 'lead').actions.actions[1].steps[0].values = { stage: { from: 'value', value: 'QUALIFIED' } }; }), 'W01_WORKFLOW_ACTION_STATE', `${W}/transitions[#0]/actionKey`);
  expectIssue(variant(b => { aliased(b); const a = obj(b, 'lead').actions.actions; a.push({ ...structuredClone(a[1]), key: 'jump', steps: [{ kind: 'update-self', key: 'done', values: { stage: { from: 'value', value: 'QUALIFIED' } } }] }); }),
    'W05_WORKFLOW_ACTION_OUTSIDE', 'objects[lead]/actions/actions[jump]');
});

test('W06 a create step into a workflow object may only give the start state, also through an alias', () => {
  const creating = values => b => {
    obj(b, 'opportunity').actions.actions[0].steps = [{ kind: 'create', key: 'lead', object: 'lead', values: { name: { from: 'value', value: 'x' }, ...values } }];
  };
  const P = 'objects[opportunity]/actions/actions[close]/steps[lead]';
  expectClean(variant(creating({})));
  expectClean(variant(creating({ status: { from: 'value', value: 'NEW' } })));
  expectIssue(variant(creating({ status: { from: 'value', value: 'WORKING' } })), 'W06_WORKFLOW_CREATE_STATE', P);
  expectIssue(variant(creating({ status: { from: 'self', field: 'title' } })), 'W06_WORKFLOW_CREATE_STATE', P);
  expectIssue(variant(b => { field(b, 'lead', 'status').aliases = ['stage']; creating({ stage: { from: 'value', value: 'QUALIFIED' } })(b); }), 'W06_WORKFLOW_CREATE_STATE', P);
  // A workflow that is off does not limit the create step.
  expectClean(variant(b => { obj(b, 'lead').workflow.enabled = false; creating({ status: { from: 'value', value: 'WORKING' } })(b); }));
});
