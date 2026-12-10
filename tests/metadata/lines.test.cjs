// F16-4: child rows edited as one table on the parent (object.json `lines`).
const { test } = require('node:test');
const { variant, obj, expectIssue, expectClean } = require('./helpers.cjs');

const set = (b, lines) => { obj(b, 'account').object.lines = lines; };
const ok = { object: 'lead', via: 'account', columns: ['name', 'score', 'next_call'] };
const at = 'objects[account]/object/lines[lead]';

test('a table of child rows with a number field and a split is clean', () => {
  expectClean(variant(b => set(b, [ok])));
  expectClean(variant(b => set(b, [{ object: 'lead', via: 'account', columns: ['name', 'phone'], numberField: 'score' }])));
  expectClean(variant(b => set(b, [{ ...ok, split: { amount: 'score', of: 'revenue' } }])));
});

test('C13: wrong child or via, bad columns, number field or split', () => {
  expectIssue(variant(b => set(b, [{ ...ok, object: 'nope' }])), 'C13_LINES', 'objects[account]/object/lines[nope]');
  expectIssue(variant(b => set(b, [{ ...ok, via: 'name' }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [ok, ok])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, columns: ['name', 'nope'] }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, columns: ['name', 'account'] }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, columns: ['name', 'name'] }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, numberField: 'phone', columns: ['name'] }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, split: { amount: 'phone', of: 'revenue' } }])), 'C13_LINES', at);
  expectIssue(variant(b => set(b, [{ ...ok, split: { amount: 'score', of: 'name' } }])), 'C13_LINES', at);
});
