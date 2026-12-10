// F15-3: read-only rules and value conditions (`where`) in access.json: schema, R11_ACCESS_WHERE, D05.
const { test } = require('node:test');
const { m, variant, obj, expectIssue, expectClean, assert } = require('./helpers.cjs');
const A = 'objects[lead]/access';
const withRules = rules => variant(b => { obj(b, 'lead').access = { entity: 'lead', rules }; });
const codes = (base, head) => m.diffBundles(base, head).map(i => `${i.code} ${i.path}`);
const W = i => `D05_ACCESS_WIDENED objects[lead]/access/rules[#${i}]`;
const own = { kind: 'own', ownerField: 'name' };
const where = values => ({ kind: 'all', where: { field: 'status', values } });

test('readOnly on any kind and where on all are clean', () => {
  expectClean(withRules([own, { kind: 'all', readOnly: true }, { ...where(['NEW']), permission: 'account.read', readOnly: true }]));
});

test('schema: readOnly is only true, where only on all and not empty', () => {
  for (const rules of [[{ kind: 'all', readOnly: false }], [{ ...own, where: { field: 'status', values: ['NEW'] } }], [where([])], [{ kind: 'none', readOnly: true }]]) {
    assert.ok(m.validateBundle(withRules(rules)).some(i => i.code === 'M01_SCHEMA_INVALID'), JSON.stringify(rules));
  }
});

test('R11_ACCESS_WHERE: an enum field with a code group, codes of that group, no repeats', () => {
  expectIssue(withRules([{ kind: 'all', where: { field: 'phone', values: ['x'] } }]), 'R11_ACCESS_WHERE', `${A}/rules[#0]/where/field`);
  expectIssue(withRules([where(['NEW', 'LOST'])]), 'R11_ACCESS_WHERE', `${A}/rules[#0]/where/values[#1]`);
  expectIssue(withRules([where(['NEW', 'NEW'])]), 'R11_ACCESS_WHERE', `${A}/rules[#0]/where/values`);
  expectIssue(withRules([{ kind: 'all', where: { field: 'nope', values: ['NEW'] } }]), 'R02_UNKNOWN_FIELD', `${A}/rules[#0]/where/field`);
});

test('D05: read-only does not cover writing; where covers only a narrower where', () => {
  assert.deepEqual(codes(withRules([{ kind: 'all', readOnly: true }]), withRules([{ kind: 'all' }])), [W(0)]);
  assert.deepEqual(codes(withRules([{ kind: 'all', readOnly: true }]), withRules([own])), [W(0)]);
  assert.deepEqual(codes(withRules([where(['NEW'])]), withRules([{ kind: 'all' }])), [W(0)]);
  assert.deepEqual(codes(withRules([where(['NEW'])]), withRules([where(['NEW', 'WORKING'])])), [W(0)]);
  assert.deepEqual(codes(withRules([where(['NEW'])]), withRules([own])), [W(0)]);
  assert.deepEqual(codes(withRules([own]), withRules([own, { kind: 'all', readOnly: true }])), [W(1)]);
});

test('D05 clean: narrowing to read-only, to a where, to fewer codes', () => {
  assert.deepEqual(codes(withRules([{ kind: 'all' }]), withRules([{ kind: 'all', readOnly: true }])), []);
  assert.deepEqual(codes(withRules([{ kind: 'all' }]), withRules([where(['NEW'])])), []);
  assert.deepEqual(codes(withRules([where(['NEW', 'WORKING'])]), withRules([where(['WORKING'])])), []);
  assert.deepEqual(codes(withRules([own]), withRules([{ ...own, readOnly: true }])), []);
  assert.deepEqual(codes(withRules([{ kind: 'all', readOnly: true }]), withRules([{ ...where(['NEW']), readOnly: true }])), []);
});

test('comments on the object definition: enabled only, closed shape', () => {
  expectClean(variant(b => { obj(b, 'lead').object.comments = { enabled: true }; }));
  assert.ok(m.validateBundle(variant(b => { obj(b, 'lead').object.comments = { enabled: true, max: 3 }; })).some(i => i.code === 'M01_SCHEMA_INVALID'));
});
