// REQ-6: calculated number fields. A formula sits on a number field, reads number fields of the same object, never loops.
const { test } = require('node:test');
const { m, variant, obj, field, expectIssue, expectClean, assert } = require('./helpers.cjs');

const add = (b, f) => obj(b, 'account').object.fields.push({ aliases: [], required: false, system: false, labelKey: 'account.label', ...f });
const at = (b, key) => `objects[account]/object/fields[${key}]/formula`;

test('a formula over number fields of the same object is clean', () => {
  expectClean(variant(b => add(b, { key: 'per_head', type: 'decimal', formula: { op: 'round', scale: 2, arg: { op: 'div', args: [{ field: 'revenue' }, { field: 'employees' }] } } })));
  expectClean(variant(b => {
    add(b, { key: 'double', type: 'decimal', formula: { op: 'mul', args: [{ field: 'revenue' }, { value: 2 }] } });
    add(b, { key: 'quad', type: 'decimal', formula: { op: 'add', args: [{ field: 'double' }, { field: 'double' }] } });
  }));
});

test('C11: not a number field, required, reads a missing or non-number field, or loops', () => {
  expectIssue(variant(b => add(b, { key: 'x', type: 'text', formula: { value: 1 } })), 'C11_FORMULA', `objects[account]/object/fields[x]/formula`);
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', required: true, formula: { value: 1 } })), 'C11_FORMULA', `objects[account]/object/fields[x]/formula`);
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', formula: { op: 'add', args: [{ field: 'name' }, { value: 1 }] } })), 'C11_FORMULA', `objects[account]/object/fields[x]/formula`);
  expectIssue(variant(b => add(b, { key: 'x', type: 'integer', formula: { op: 'add', args: [{ field: 'nope' }, { value: 1 }] } })), 'C11_FORMULA', `objects[account]/object/fields[x]/formula`);
  const loop = variant(b => {
    add(b, { key: 'a1', type: 'integer', formula: { op: 'add', args: [{ field: 'a2' }, { value: 1 }] } });
    add(b, { key: 'a2', type: 'integer', formula: { op: 'add', args: [{ field: 'a1' }, { value: 1 }] } });
  });
  expectIssue(loop, 'C11_FORMULA', `objects[account]/object/fields[a1]/formula`);
  expectIssue(loop, 'C11_FORMULA', `objects[account]/object/fields[a2]/formula`);
});

test('the schema refuses an unknown operator or a single argument', () => {
  assert.equal(m.fieldDefSchema.safeParse({ key: 'x', type: 'integer', labelKey: 'l', formula: { op: 'pow', args: [{ value: 1 }, { value: 2 }] } }).success, false);
  assert.equal(m.fieldDefSchema.safeParse({ key: 'x', type: 'integer', labelKey: 'l', formula: { op: 'add', args: [{ value: 1 }] } }).success, false);
});
