// Approval, the pure parts (F5-2, docs/framework/design/F5-approval.md): policy pick, approvers from the org chart,
// request and step states, notification recipients and texts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../dist');
const { chart } = require('./virtual-org.cjs');

const step = (id, order, key) => ({ id, order, mode: 'SEQUENTIAL', approvers: [{ type: 'ORG_HEAD', key }], dueBusinessDays: 0 });
const oneStep = { key: 'head', steps: [step('head', 1, 'requester')] };
const twoSteps = { key: 'two', steps: [step('second', 2, 'next'), step('first', 1, 'requester')] };
const approvers = (requester, route = oneStep, c = chart) => {
  const r = e.resolveApprovers(c, requester, route);
  return r.ok ? r.steps.map(s => s.approver) : r.reason;
};

test('the head of the requester unit approves; ids come back in upper case', () => {
  assert.deepEqual(approvers('s-1a-1'), ['H-BR-CAP-1A']);
  assert.deepEqual(approvers('s-south-1'), ['H-BR-SOUTH-1A']);
  const r = e.resolveApprovers(chart, 's-1a-1', oneStep);
  assert.deepEqual(r, { ok: true, steps: [{ stepNo: 1, stepKey: 'head', approver: 'H-BR-CAP-1A', unitId: 'br-cap-1a' }] });
});

test('ids compare without case, in the chart and in the request', () => {
  assert.deepEqual(approvers('S-1A-1'), ['H-BR-CAP-1A']);
  const upper = { units: chart.units.map(u => ({ ...u, headUserId: u.headUserId.toUpperCase() })), members: chart.members.map(m => ({ ...m, userId: m.userId.toUpperCase() })) };
  assert.deepEqual(approvers('s-1b-1', oneStep, upper), ['H-BR-CAP-1B']);
  assert.deepEqual(approvers('H-br-cap-1a', oneStep, upper), ['H-DIV-CAP-1']);
});

test('a requester who is not in the chart, or no chart at all, is refused', () => {
  assert.equal(approvers('nobody'), 'REQUESTER_NOT_IN_CHART');
  assert.equal(e.resolveApprovers(undefined, 's-1a-1', oneStep).reason, 'REQUESTER_NOT_IN_CHART');
});

test('a unit without a head is refused; nothing climbs further up', () => {
  const headless = { ...chart, units: chart.units.map(u => (u.id === 'br-cap-1a' ? { ...u, headUserId: undefined } : u)) };
  assert.equal(approvers('s-1a-1', oneStep, headless), 'NO_HEAD');
  assert.deepEqual(approvers('s-1b-1', oneStep, headless), ['H-BR-CAP-1B']);
});

test('a head who requests goes to the head right above; at the top it is refused', () => {
  assert.deepEqual(approvers('h-br-cap-1a'), ['H-DIV-CAP-1']);
  assert.deepEqual(approvers('h-div-cap-1'), ['H-REG-CAP']);
  assert.equal(approvers('h-dom'), 'NO_PARENT');
  const headlessAbove = { ...chart, units: chart.units.map(u => (u.id === 'div-cap-1' ? { ...u, headUserId: undefined } : u)) };
  assert.equal(approvers('h-br-cap-1a', oneStep, headlessAbove), 'NO_HEAD');
});

test('a database chart lists the head as a member of their own unit: the same rules hold', () => {
  const db = { units: chart.units, members: [...chart.members, { userId: 'h-br-cap-1a', unitId: 'br-cap-1a' }, { userId: 'h-dom', unitId: 'dom' }] };
  assert.deepEqual(approvers('h-br-cap-1a', oneStep, db), ['H-DIV-CAP-1']);
  assert.deepEqual(approvers('s-1a-1', oneStep, db), ['H-BR-CAP-1A']);
  assert.equal(approvers('h-dom', oneStep, db), 'NO_PARENT');
});

test('next: the head above the unit of the previous approver, in step order', () => {
  assert.deepEqual(approvers('s-1a-1', twoSteps), ['H-BR-CAP-1A', 'H-DIV-CAP-1']);
  assert.deepEqual(approvers('h-br-cap-1a', twoSteps), ['H-DIV-CAP-1', 'H-REG-CAP']);
  assert.equal(approvers('h-reg-cap', twoSteps), 'NO_PARENT');
  const r = e.resolveApprovers(chart, 's-1a-1', twoSteps);
  assert.deepEqual(r.steps.map(s => [s.stepNo, s.stepKey]), [[1, 'first'], [2, 'second']]);
});

test('the same person twice, or the requester as a later approver, is refused', () => {
  const twice = { ...chart, units: chart.units.map(u => (u.id === 'div-cap-1' ? { ...u, headUserId: 'h-br-cap-1a' } : u)) };
  assert.equal(approvers('s-1a-1', twoSteps, twice), 'REPEATED_APPROVER');
  const back = { ...chart, units: chart.units.map(u => (u.id === 'div-cap-1' ? { ...u, headUserId: 's-1a-1' } : u)) };
  assert.equal(approvers('s-1a-1', twoSteps, back), 'REPEATED_APPROVER');
});

test('a broken chart or an unsupported step is refused', () => {
  assert.equal(approvers('s-1a-1', oneStep, { ...chart, members: [...chart.members, { userId: 's-1a-1', unitId: 'br-cap-1b' }] }), 'BROKEN_CHART');
  assert.equal(approvers('s-1a-1', oneStep, { ...chart, units: chart.units.map(u => (u.id === 'br-cap-1a' ? { ...u, parentId: 'gone' } : u)) }), 'BROKEN_CHART');
  assert.equal(approvers('s-1a-1', { key: 'x', steps: [step('a', 1, 'next')] }), 'UNSUPPORTED_STEP');
  assert.equal(approvers('s-1a-1', { key: 'x', steps: [{ ...step('a', 1, 'requester'), mode: 'ALL' }] }), 'UNSUPPORTED_STEP');
  assert.equal(approvers('s-1a-1', { key: 'x', steps: [{ ...step('a', 1, 'requester'), approvers: [{ type: 'ROLE', key: 'requester' }] }] }), 'UNSUPPORTED_STEP');
});

const approval = {
  entity: 'lead',
  policies: [
    { id: 'low', priority: 1, actionKeys: ['exclude'], condition: { op: 'not', arg: { op: 'isEmpty', field: 'status' } }, routeKey: 'head' },
    { id: 'high', priority: 9, actionKeys: ['exclude', 'revert'], condition: { op: 'eq', field: 'status', value: 'NEW' }, routeKey: 'two' },
    { id: 'lost', priority: 5, actionKeys: ['lost'], condition: { op: 'not', arg: { op: 'isEmpty', field: 'status' } }, routeKey: 'missing' },
  ],
  routes: [oneStep, twoSteps],
};

test('policy pick: the highest priority whose condition holds; none means no approval', () => {
  assert.equal(e.pickPolicy(approval, 'exclude', { status: 'NEW' }).policy.id, 'high');
  assert.equal(e.pickPolicy(approval, 'exclude', { status: 'NEW' }).route.key, 'two');
  assert.equal(e.pickPolicy(approval, 'exclude', { status: 'OPEN' }).policy.id, 'low');
  assert.equal(e.pickPolicy(approval, 'exclude', { status: '' }), undefined);
  assert.equal(e.pickPolicy(approval, 'convert', { status: 'NEW' }), undefined);
  assert.equal(e.pickPolicy(undefined, 'exclude', { status: 'NEW' }), undefined);
  assert.deepEqual(e.policiesFor(approval, 'exclude').map(p => p.id), ['high', 'low']);
  assert.equal(e.actionHasApproval(approval, 'revert'), true);
  assert.equal(e.actionHasApproval(approval, 'convert'), false);
  // A winning policy without its route is not skipped: the caller must refuse rather than run without approval.
  assert.deepEqual(e.pickPolicy(approval, 'lost', { status: 'NEW' }), { policy: approval.policies[2], route: undefined });
  const model = { object: k => (k === 'lead' ? { approval } : undefined) };
  assert.equal(e.objectApproval(model, 'lead'), approval);
  assert.equal(e.objectApproval(model, 'account'), undefined);
});
