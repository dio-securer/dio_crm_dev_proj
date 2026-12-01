// Approval request and step states (F5-2): approve, advance, reject with a reason, cancel by the requester, and refusals.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../dist');

const AT = '2026-12-01T03:00:00.000Z';
const one = () => e.newRequestState('s-1a-1', [{ stepNo: 1, stepKey: 'head', approver: 'h-br-cap-1a', unitId: 'br-cap-1a' }]);
const two = () => e.newRequestState('s-1a-1', [{ stepNo: 1, stepKey: 'first', approver: 'H-BR-CAP-1A', unitId: 'a' }, { stepNo: 2, stepKey: 'second', approver: 'H-DIV-CAP-1', unitId: 'b' }]);

test('a new request: pending, first step pending, the rest waiting, ids in upper case', () => {
  const s = two();
  assert.equal(s.status, 'PENDING');
  assert.equal(s.requester, 'S-1A-1');
  assert.deepEqual(s.steps.map(x => x.status), ['PENDING', 'WAITING']);
  assert.equal(e.currentStep(s).approver, 'H-BR-CAP-1A');
  assert.equal(e.currentStep(one()).approver, 'H-BR-CAP-1A');
});

test('approving the only step closes the request as APPROVED; the approver compares without case', () => {
  const r = e.applyDecision(one(), { kind: 'approve', by: 'h-br-cap-1a', at: AT, text: '  ok  ' });
  assert.equal(r.ok, true);
  assert.equal(r.outcome, 'APPROVED');
  assert.equal(r.state.status, 'APPROVED');
  assert.deepEqual(r.step, { stepNo: 1, stepKey: 'head', approver: 'H-BR-CAP-1A', status: 'APPROVED', decidedAt: AT, comment: 'ok' });
  assert.equal(r.state.closedBy, 'H-BR-CAP-1A');
  assert.equal(e.currentStep(r.state), undefined);
});

test('two steps: the first approval advances, the second closes', () => {
  const a = e.applyDecision(two(), { kind: 'approve', by: 'H-BR-CAP-1A', at: AT });
  assert.equal(a.outcome, 'ADVANCED');
  assert.equal(a.state.status, 'PENDING');
  assert.equal(a.state.currentStep, 2);
  assert.deepEqual(a.state.steps.map(x => x.status), ['APPROVED', 'PENDING']);
  assert.equal(a.step.comment, undefined);
  // The first approver cannot decide the second step.
  assert.deepEqual(e.applyDecision(a.state, { kind: 'approve', by: 'H-BR-CAP-1A', at: AT }), { ok: false, error: 'NOT_APPROVER' });
  const b = e.applyDecision(a.state, { kind: 'approve', by: 'h-div-cap-1', at: AT });
  assert.equal(b.outcome, 'APPROVED');
  assert.deepEqual(b.state.steps.map(x => x.status), ['APPROVED', 'APPROVED']);
});

test('reject needs a reason of 1 to 500 characters and closes the request, waiting steps cancelled', () => {
  for (const text of [undefined, null, '', '   ', 7, 'x'.repeat(501)]) {
    assert.deepEqual(e.applyDecision(two(), { kind: 'reject', by: 'H-BR-CAP-1A', at: AT, text }), { ok: false, error: 'INVALID_DECISION_INPUT' });
  }
  const r = e.applyDecision(two(), { kind: 'reject', by: 'H-BR-CAP-1A', at: AT, text: 'no' });
  assert.equal(r.outcome, 'REJECTED');
  assert.equal(r.state.status, 'REJECTED');
  assert.deepEqual(r.state.steps.map(x => x.status), ['REJECTED', 'CANCELLED']);
  assert.equal(r.step.comment, 'no');
  assert.equal(e.applyDecision(two(), { kind: 'approve', by: 'H-BR-CAP-1A', at: AT, text: 'x'.repeat(501) }).error, 'INVALID_DECISION_INPUT');
});

test('only the requester cancels, with or without a reason; open steps are cancelled', () => {
  assert.deepEqual(e.applyDecision(two(), { kind: 'cancel', by: 'H-BR-CAP-1A', at: AT }), { ok: false, error: 'NOT_REQUESTER' });
  const r = e.applyDecision(two(), { kind: 'cancel', by: 's-1a-1', at: AT });
  assert.equal(r.outcome, 'CANCELLED');
  assert.deepEqual(r.state.steps.map(x => x.status), ['CANCELLED', 'CANCELLED']);
  assert.equal(r.state.closedBy, 'S-1A-1');
  assert.equal(e.applyDecision(two(), { kind: 'cancel', by: 'S-1A-1', at: AT, text: 'oops' }).ok, true);
  assert.equal(e.applyDecision(two(), { kind: 'cancel', by: 'S-1A-1', at: AT, text: 'x'.repeat(501) }).error, 'INVALID_DECISION_INPUT');
});

test('the requester never approves; nobody decides a closed request', () => {
  const self = { ...one(), steps: [{ ...one().steps[0], approver: 'S-1A-1' }] };
  assert.deepEqual(e.applyDecision(self, { kind: 'approve', by: 's-1a-1', at: AT }), { ok: false, error: 'SELF_APPROVAL' });
  assert.deepEqual(e.applyDecision(one(), { kind: 'reject', by: 'S-1A-1', at: AT, text: 'x' }), { ok: false, error: 'SELF_APPROVAL' });
  assert.deepEqual(e.applyDecision(one(), { kind: 'approve', by: 'someone', at: AT }), { ok: false, error: 'NOT_APPROVER' });
  const done = e.applyDecision(one(), { kind: 'approve', by: 'H-BR-CAP-1A', at: AT }).state;
  for (const kind of ['approve', 'reject', 'cancel']) {
    assert.deepEqual(e.applyDecision(done, { kind, by: kind === 'cancel' ? 'S-1A-1' : 'H-BR-CAP-1A', at: AT, text: 'x' }), { ok: false, error: 'APPROVAL_NOT_PENDING' });
  }
  const cancelled = e.applyDecision(one(), { kind: 'cancel', by: 'S-1A-1', at: AT }).state;
  assert.deepEqual(e.applyDecision(cancelled, { kind: 'approve', by: 'H-BR-CAP-1A', at: AT }), { ok: false, error: 'APPROVAL_NOT_PENDING' });
});
