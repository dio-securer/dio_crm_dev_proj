// Approval load-time checks (F5-1, docs/framework/design/F5-approval.md): approval.json on the fixture's lead workflow.
const { test } = require('node:test');
const { m, variant, obj, expectIssue, expectClean, assert } = require('./helpers.cjs');
const A = 'objects[lead]/approval';

const approval = () => ({
  entity: 'lead',
  policies: [{ id: 'gate', priority: 10, actionKeys: ['qualify'], condition: { op: 'not', arg: { op: 'isEmpty', field: 'status' } }, routeKey: 'head' }],
  routes: [{ key: 'head', steps: [{ id: 'one', order: 1, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'requester' }], dueBusinessDays: 0 }] }],
});
/** The fixture with an approval on lead, changed by `edit(approval, bundle)`. */
const withApproval = (edit = () => {}) => variant(b => { obj(b, 'lead').approval = approval(); edit(obj(b, 'lead').approval, b); });
const step = ap => ap.routes[0].steps[0];

test('an approval on a transition action is clean, also with a two-step route', () => {
  expectClean(withApproval());
  expectClean(withApproval(ap => { ap.routes[0].steps.push({ id: 'two', order: 2, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'next' }], dueBusinessDays: 0 }); }));
  expectClean(withApproval(ap => { ap.policies.push({ ...structuredClone(ap.policies[0]), id: 'other', priority: 5 }); }));
});

test('the file is read from objects/<object>/approval.json and written back the same', () => {
  const b = withApproval();
  const files = m.filesFromBundle(b);
  const file = files.find(f => f.path === 'metadata/objects/lead/approval.json');
  assert.ok(file);
  const back = m.bundleFromFiles(files);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(obj(back.bundle, 'lead').approval, obj(b, 'lead').approval);
});

test('the schema takes only the three additions: entity, actionKeys, ORG_HEAD', () => {
  for (const bad of [ap => { delete ap.entity; }, ap => { delete ap.policies[0].actionKeys; }, ap => { ap.policies[0].actionKeys = []; },
    ap => { step(ap).approvers[0].type = 'BOSS'; }, ap => { ap.extra = 1; }, ap => { ap.policies[0].extra = 1; }, ap => { step(ap).extra = 1; }]) {
    const issues = m.validateBundle(withApproval(bad));
    assert.ok(issues.some(i => i.code === 'M01_SCHEMA_INVALID'), JSON.stringify(issues));
  }
});

test('R01 the entity is not the object of the folder', () => {
  expectIssue(withApproval(ap => { ap.entity = 'account'; }), 'R01_UNKNOWN_ENTITY', `${A}/entity`);
});

test('R07 an action key that is not an action of the object', () => {
  expectIssue(withApproval(ap => { ap.policies[0].actionKeys.push('nope'); }), 'R07_UNKNOWN_ACTION', `${A}/policies[gate]/actionKeys[#1]`);
});

test('R02 and R10 in the policy condition', () => {
  expectIssue(withApproval(ap => { ap.policies[0].condition = { op: 'eq', field: 'nope', value: 1 }; }), 'R02_UNKNOWN_FIELD', `${A}/policies[gate]/condition/field`);
  expectIssue(withApproval(ap => { ap.policies[0].condition = { op: 'gt', field: 'name', value: 1 }; }), 'R10_OPERATOR_TYPE', `${A}/policies[gate]/condition/op`);
});

test('R08 duplicate policy ids, route keys, step ids and step orders', () => {
  expectIssue(withApproval(ap => { ap.policies.push({ ...structuredClone(ap.policies[0]), priority: 1 }); }), 'R08_DUPLICATE_KEY', `${A}/policies[gate]/id`);
  expectIssue(withApproval(ap => { ap.routes.push(structuredClone(ap.routes[0])); }), 'R08_DUPLICATE_KEY', `${A}/routes[head]/key`);
  expectIssue(withApproval(ap => { ap.routes[0].steps.push({ ...structuredClone(step(ap)), order: 2, approvers: [{ type: 'ORG_HEAD', key: 'next' }] }); }), 'R08_DUPLICATE_KEY', `${A}/routes[head]/steps[one]/id`);
  expectIssue(withApproval(ap => { ap.routes[0].steps.push({ ...structuredClone(step(ap)), id: 'two', approvers: [{ type: 'ORG_HEAD', key: 'next' }] }); }), 'R08_DUPLICATE_KEY', `${A}/routes[head]/steps[two]/order`);
});

test('B01 an approval on an action that is on no transition of a workflow that is on', () => {
  const extra = (ap, b) => {
    const actions = obj(b, 'lead').actions.actions;
    actions.push({ key: 'note', labelKey: 'lead.action.start', featureKey: 'lead', permission: 'account.update', condition: actions[1].condition, confirmKey: 'lead.action.start.confirm', enabled: true });
    ap.policies[0].actionKeys = ['note'];
  };
  expectIssue(withApproval(extra), 'B01_APPROVAL_NOT_TRANSITION', `${A}/policies[gate]/actionKeys[#0]`);
  expectIssue(withApproval((ap, b) => { obj(b, 'lead').workflow.enabled = false; }), 'B01_APPROVAL_NOT_TRANSITION', `${A}/policies[gate]/actionKeys[#0]`);
  expectIssue(withApproval((ap, b) => { delete obj(b, 'lead').workflow; }), 'B01_APPROVAL_NOT_TRANSITION', `${A}/policies[gate]/actionKeys[#0]`);
});

test('B02 a policy route that is not in routes', () => {
  expectIssue(withApproval(ap => { ap.policies[0].routeKey = 'missing'; }), 'B02_APPROVAL_UNKNOWN_ROUTE', `${A}/policies[gate]/routeKey`);
});

test('B03 every value F5 does not run, naming the field', () => {
  const S = `${A}/routes[head]/steps[one]`;
  const cases = [
    [ap => { step(ap).mode = 'ALL'; }, `${S}/mode`],
    [ap => { step(ap).mode = 'ANY'; }, `${S}/mode`],
    [ap => { step(ap).approvers.push({ type: 'ORG_HEAD', key: 'requester' }); }, `${S}/approvers`],
    [ap => { step(ap).approvers[0].type = 'ROLE'; }, `${S}/approvers[#0]/type`],
    [ap => { step(ap).approvers[0].type = 'MEMBERSHIP'; }, `${S}/approvers[#0]/type`],
    [ap => { step(ap).approvers[0].key = 'boss'; }, `${S}/approvers[#0]/key`],
    [ap => { step(ap).dueBusinessDays = 3; }, `${S}/dueBusinessDays`],
    [ap => { step(ap).alternateMembershipId = 'm1'; }, `${S}/alternateMembershipId`],
  ];
  for (const [edit, path] of cases) {
    const issues = expectIssue(withApproval(edit), 'B03_APPROVAL_UNSUPPORTED', path);
    const field = path.slice(S.length + 1);
    assert.ok(issues.find(i => i.path === path).message.includes(field));
  }
});

test('B04 two policies of one action with the same priority', () => {
  expectIssue(withApproval(ap => { ap.policies.push({ ...structuredClone(ap.policies[0]), id: 'other' }); }), 'B04_APPROVAL_PRIORITY_TIE', `${A}/policies[other]/priority`);
  // The same priority on different actions is fine.
  expectClean(withApproval(ap => { ap.policies.push({ ...structuredClone(ap.policies[0]), id: 'other', actionKeys: ['start'] }); }));
});

test('B05 the first step must take the head of the requester', () => {
  expectIssue(withApproval(ap => { step(ap).approvers[0].key = 'next'; }), 'B05_APPROVAL_FIRST_STEP', `${A}/routes[head]/steps[one]/approvers`);
  // The first step is the one with the smallest order, not the first in the list.
  const later = withApproval(ap => { ap.routes[0].steps.unshift({ id: 'two', order: 2, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'next' }], dueBusinessDays: 0 }); });
  expectClean(later);
  // A later step must take `next`: `requester` again would name the same approver twice and fail when it runs.
  expectIssue(withApproval(ap => { ap.routes[0].steps.push({ id: 'two', order: 2, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'requester' }], dueBusinessDays: 0 }); }),
    'B05_APPROVAL_FIRST_STEP', `${A}/routes[head]/steps[two]/approvers`);
});

test('no approval file changes nothing', () => {
  expectClean(variant(() => {}));
  assert.equal(obj(m.bundleFromFiles(m.filesFromBundle(variant(() => {}))).bundle, 'lead').approval, undefined);
});
