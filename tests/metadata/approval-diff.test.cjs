// D09 (F5-1, owner decision 3): removing an approval or changing its condition is a widening; adding one is not.
const { test } = require('node:test');
const { m, variant, obj, assert } = require('./helpers.cjs');

const approval = () => ({
  entity: 'lead',
  policies: [{ id: 'gate', priority: 10, actionKeys: ['qualify', 'start'], condition: { op: 'not', arg: { op: 'isEmpty', field: 'status' } }, routeKey: 'head' }],
  routes: [{ key: 'head', steps: [{ id: 'one', order: 1, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'requester' }], dueBusinessDays: 0 }] }],
});
const withApproval = (edit = () => {}) => variant(b => { obj(b, 'lead').approval = approval(); edit(obj(b, 'lead').approval, b); });
const d09 = (base, head) => m.diffBundles(base, head).filter(i => i.code === 'D09_APPROVAL_REMOVED');
const P = 'objects[lead]/approval/policies[gate]';

test('adding an approval, or adding an action to one, is narrowing and passes', () => {
  assert.deepEqual(m.diffBundles(variant(() => {}), withApproval()), []);
  assert.deepEqual(m.diffBundles(withApproval(ap => { ap.policies[0].actionKeys = ['start']; }), withApproval()), []);
  assert.deepEqual(m.diffBundles(withApproval(), withApproval()), []);
});

test('removing the file, the policy or one action is D09 for each action that lost it', () => {
  const none = d09(withApproval(), variant(() => {}));
  assert.deepEqual(none.map(i => [i.path, i.data.action]), [[P, 'qualify'], [P, 'start']]);
  assert.equal(none[0].severity, 'error');
  assert.deepEqual(d09(withApproval(), withApproval(ap => { ap.policies = []; })).length, 2);
  const one = d09(withApproval(), withApproval(ap => { ap.policies[0].actionKeys = ['qualify']; }));
  assert.deepEqual(one.map(i => i.data), [{ entity: 'lead', action: 'start', policy: 'gate' }]);
});

test('changing the condition of a policy is D09, renaming the policy too', () => {
  assert.equal(d09(withApproval(), withApproval(ap => { ap.policies[0].condition = { op: 'eq', field: 'status', value: 'NEW' }; })).length, 2);
  assert.equal(d09(withApproval(), withApproval(ap => { ap.policies[0].id = 'gate2'; })).length, 2);
});

test('any change of the route of an approved action is D09: another key, a step removed or changed', () => {
  const two = ap => { ap.routes[0].steps.push({ id: 'two', order: 2, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key: 'next' }], dueBusinessDays: 0 }); };
  const other = ap => { ap.routes.push({ ...structuredClone(ap.routes[0]), key: 'other' }); ap.policies[0].routeKey = 'other'; };
  assert.equal(d09(withApproval(two), withApproval()).length, 2);
  assert.equal(d09(withApproval(), withApproval(other)).length, 2);
  assert.equal(d09(withApproval(two), withApproval(ap => { two(ap); ap.routes[0].steps[1].order = 3; })).length, 2);
  // A route no approved action uses may change freely; the same route passes.
  assert.deepEqual(d09(withApproval(ap => { ap.routes.push({ ...structuredClone(ap.routes[0]), key: 'spare' }); }), withApproval()), []);
  assert.deepEqual(d09(withApproval(two), withApproval(two)), []);
});

test('the widening is named as approval.json with the action and the policy, and a publish can take it back', () => {
  const head = variant(() => {});
  const [w] = d09(withApproval(), head).map(i => m.wideningOf(i, head));
  assert.deepEqual(w, { file: 'metadata/objects/lead/approval.json', to: { kind: 'approval-removed', action: 'qualify', policy: 'gate' } });
  assert.deepEqual(m.parseWidenings([w]), [w]);
  const [first] = d09(withApproval(), head);
  for (const data of [undefined, { ...first.data, entity: '../x' }, { ...first.data, action: 'a b' }, { ...first.data, policy: 7 }]) {
    assert.equal(m.wideningOf({ ...first, data }, head), null);
  }
});
