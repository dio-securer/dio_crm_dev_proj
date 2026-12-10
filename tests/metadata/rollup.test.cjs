// F16-3: totals over child records. A rollup is a number field that sums a number field (or counts the rows) of a child
// object whose reference field points at this object; it is never required, never a formula, never a sum of a rollup.
const { test } = require('node:test');
const { m, variant, obj, expectIssue, expectClean, assert } = require('./helpers.cjs');

const add = (b, f) => obj(b, 'account').object.fields.push({ aliases: [], required: false, system: false, labelKey: 'account.label', ...f });
const at = key => `objects[account]/object/fields[${key}]/rollup`;

test('a sum of a child number field and a count of child rows are clean', () => {
  expectClean(variant(b => add(b, { key: 'lead_score', type: 'decimal', rollup: { object: 'lead', via: 'account', op: 'sum', field: 'score' } })));
  expectClean(variant(b => add(b, { key: 'lead_count', type: 'integer', rollup: { object: 'lead', via: 'account', op: 'count' } })));
  // A formula may read a rollup (the difference of a total and its target).
  expectClean(variant(b => {
    add(b, { key: 'lead_score', type: 'decimal', rollup: { object: 'lead', via: 'account', op: 'sum', field: 'score' } });
    add(b, { key: 'gap', type: 'decimal', formula: { op: 'sub', args: [{ field: 'revenue' }, { field: 'lead_score' }] } });
  }));
});

test('C12: not a number field, required, with a formula, unknown child, wrong via, bad summed field', () => {
  const sum = { object: 'lead', via: 'account', op: 'sum', field: 'score' };
  expectIssue(variant(b => add(b, { key: 'x', type: 'text', rollup: sum })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', required: true, rollup: sum })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', formula: { value: 1 }, rollup: sum })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', rollup: { ...sum, object: 'nope' } })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', rollup: { ...sum, via: 'name' } })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', rollup: { ...sum, field: 'phone' } })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', rollup: { object: 'lead', via: 'account', op: 'sum' } })), 'C12_ROLLUP', at('x'));
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', rollup: { object: 'lead', via: 'account', op: 'count', field: 'score' } })), 'C12_ROLLUP', at('x'));
});

test('the schema refuses an unknown operator', () => {
  assert.equal(m.fieldDefSchema.safeParse({ key: 'x', type: 'integer', labelKey: 'l', rollup: { object: 'a', via: 'b', op: 'avg' } }).success, false);
});
