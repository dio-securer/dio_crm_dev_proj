// Engine actions, the pure part (F3-6): inputs, condition, value sources, canAction.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkActionInputs, conditionHolds, sourceValue, canAction } = require('../dist');

const action = { inputs: [{ key: 'acc', type: 'reference', required: false }, { key: 'name', type: 'text', required: true, maxLength: 5 }] };

test('inputs: known keys only, record ids for references, text within its length, required ones present', () => {
  assert.deepEqual(checkActionInputs(action, { acc: '12', name: ' ab ' }), { ok: true, inputs: { acc: '12', name: 'ab' } });
  assert.deepEqual(checkActionInputs(action, { name: 'x' }), { ok: true, inputs: { acc: null, name: 'x' } });
  const bad = checkActionInputs(action, { acc: '1 OR 1', name: 'toolong', extra: 1 });
  assert.deepEqual(bad.errors.map(e => `${e.code}:${e.input}`).sort(), ['TOO_LONG:name', 'TYPE:acc', 'UNKNOWN_INPUT:extra']);
  assert.deepEqual(checkActionInputs(action, {}).errors, [{ code: 'REQUIRED', input: 'name' }]);
  assert.equal(checkActionInputs(action, [1]).ok, false);
  // Only spaces is empty: a required input is refused, an optional one is left empty.
  assert.deepEqual(checkActionInputs(action, { name: '   ' }).errors, [{ code: 'REQUIRED', input: 'name' }]);
  assert.deepEqual(checkActionInputs(action, { acc: ' \t', name: 'x' }), { ok: true, inputs: { acc: null, name: 'x' } });
});

test('enum inputs (F10-6): only an active code of the group; without the codes every value is refused', () => {
  const pick = { inputs: [{ key: 'reason', type: 'enum', codeGroup: 'why', required: true }] };
  const codes = r => (r.codeGroup === 'why' ? ['A', 'B'] : []);
  assert.deepEqual(checkActionInputs(pick, { reason: ' B ' }, codes), { ok: true, inputs: { reason: 'B' } });
  assert.deepEqual(checkActionInputs(pick, { reason: 'C' }, codes).errors, [{ code: 'BAD_ENUM', input: 'reason' }]);
  assert.deepEqual(checkActionInputs(pick, { reason: 'A' }).errors, [{ code: 'BAD_ENUM', input: 'reason' }]);
  assert.deepEqual(checkActionInputs(pick, {}, codes).errors, [{ code: 'REQUIRED', input: 'reason' }]);
});

test('F11-1: date, date-time and true/false inputs; a wrong value is TYPE', () => {
  const a = { inputs: [{ key: 'day', type: 'date' }, { key: 'at', type: 'datetime' }, { key: 'flag', type: 'boolean' }] };
  assert.deepEqual(checkActionInputs(a, { day: '2026-12-31', at: '2026-12-03T09:30+09:00', flag: true }), { ok: true, inputs: { day: '2026-12-31', at: '2026-12-03T00:30:00.000Z', flag: true } });
  assert.deepEqual(checkActionInputs(a, { flag: 'false' }), { ok: true, inputs: { day: null, at: null, flag: false } });
  assert.deepEqual(checkActionInputs(a, { day: '2026-02-30', at: '2026-12-03T09:30', flag: 'yes' }).errors, [{ code: 'TYPE', input: 'day' }, { code: 'TYPE', input: 'at' }, { code: 'TYPE', input: 'flag' }]);
  assert.deepEqual(checkActionInputs(a, { day: 20261231, flag: 1 }).errors, [{ code: 'TYPE', input: 'day' }, { code: 'TYPE', input: 'flag' }]);
});

test('condition: all/any/not/eq/ne/in/isEmpty; anything else fails closed', () => {
  const v = { status: 'NEW', owner: null };
  assert.equal(conditionHolds({ op: 'not', arg: { field: 'status', op: 'eq', value: 'CONVERTED' } }, v), true);
  assert.equal(conditionHolds({ op: 'all', args: [{ field: 'owner', op: 'isEmpty' }, { field: 'status', op: 'in', value: ['NEW'] }] }, v), true);
  assert.equal(conditionHolds({ field: 'status', op: 'gt', value: 'A' }, v), false);
  assert.equal(conditionHolds(undefined, v), false);
});

test('value sources and the action grant', () => {
  const ctx = { self: { hospital_name: 'H' }, selfId: '7', steps: new Map([['account', '3'], ['skipped', null]]), inputs: { acc: null, name: 'N' } };
  assert.equal(sourceValue({ from: 'self', field: 'hospital_name' }, ctx), 'H');
  assert.equal(sourceValue({ from: 'record' }, ctx), '7');
  assert.equal(sourceValue({ from: 'input', input: 'acc', otherwise: { from: 'step', step: 'account' } }, ctx), '3');
  assert.equal(sourceValue({ from: 'step', step: 'skipped' }, ctx), null);
  const sets = [{ key: 's', actions: { 'lead.convert': true } }];
  assert.equal(canAction({ sets }, 'lead.convert'), true);
  assert.equal(canAction({ sets: [{ key: 'x' }] }, 'lead.convert'), false);
  assert.equal(canAction({ sets, restrictions: [{ key: 'r', actions: { 'lead.convert': true } }] }, 'lead.convert'), false);
});

test('feature switch, self fields read and input-backed values (F3-6 review)', () => {
  const { actionFeatureOn, selfFieldsRead, fromInput } = require('../dist');
  const model = { bundle: { features: { items: [{ key: 'on', enabled: true }, { key: 'off', enabled: false }] } } };
  assert.deepEqual([actionFeatureOn(model, { featureKey: 'on' }), actionFeatureOn(model, { featureKey: 'off' }), actionFeatureOn(model, { featureKey: 'none' })], [true, false, false]);
  const a = { steps: [{ kind: 'create', values: { x: { from: 'self', field: 'b' }, y: { from: 'input', input: 'i', otherwise: { from: 'self', field: 'a' } } } }] };
  assert.deepEqual(selfFieldsRead(a), ['a', 'b']);
  assert.equal(fromInput({ from: 'input', input: 'i', otherwise: { from: 'step', step: 's' } }, { i: '3' }), true);
  assert.equal(fromInput({ from: 'input', input: 'i', otherwise: { from: 'step', step: 's' } }, { i: null }), false);
});
