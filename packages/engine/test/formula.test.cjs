// REQ-6: calculated fields are worked out from the record after the write, fitted to their field, and never written by a client.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../dist');

const f = (key, type, formula, more = {}) => ({ key, type, labelKey: 'l', required: false, system: false, aliases: [], ...(formula ? { formula } : {}), ...more });
const amount = f('amount', 'decimal'), paid = f('paid', 'decimal');
const due = f('due', 'decimal', { op: 'sub', args: [{ field: 'amount' }, { field: 'paid' }] }, { scale: 0 });
const rate = f('rate', 'decimal', { op: 'round', scale: 1, arg: { op: 'mul', args: [{ op: 'div', args: [{ field: 'paid' }, { field: 'amount' }] }, { value: 100 }] } }, { scale: 2 });
const count = f('count', 'integer', { op: 'div', args: [{ field: 'amount' }, { value: 3 }] });

test('computes every formula over the whole record, and formulas may read formulas', () => {
  const twice = f('twice', 'decimal', { op: 'mul', args: [{ field: 'due' }, { value: 2 }] });
  assert.deepEqual(e.formulaValues([amount, paid, due, rate, twice, count], { amount: 1000, paid: 250 }), { due: 750, rate: 25, twice: 1500, count: 333 });
});

test('an empty argument or a division by zero gives an empty result', () => {
  assert.deepEqual(e.formulaValues([amount, paid, due, rate], { amount: 1000, paid: null }), { due: null, rate: null });
  assert.deepEqual(e.formulaValues([amount, paid, rate], { amount: 0, paid: 5 }), { rate: null });
  assert.deepEqual(e.formulaValues([amount, paid], { amount: 1 }), {});
});

test('evaluateFormula follows the operators left to right', () => {
  assert.equal(e.evaluateFormula({ op: 'sub', args: [{ value: 10 }, { value: 3 }, { value: 2 }] }, {}), 5);
  assert.equal(e.evaluateFormula({ op: 'div', args: [{ value: 12 }, { value: 2 }, { value: 3 }] }, {}), 2);
  assert.equal(e.evaluateFormula({ op: 'round', scale: 0, arg: { value: 2.5 } }, {}), 3);
});
