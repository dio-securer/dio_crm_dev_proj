// F15-3: read-only rules, value conditions (`where`) and permissions from the permission sets of the settings.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { accessPredicate, filterRows, writeRules } = require('../dist');

const rows = [
  { id: 'g', owner: 'u1', category: 'GUIDE' },
  { id: 'p', owner: 'u9', category: 'PRICE_LIST' },
  { id: 'm', owner: 'u9', category: 'MARKETING' },
];
const ids = (rules, who) => filterRows(rules, who, rows).map(r => r.id);
const rep = { userId: 'u1', permissions: [] };

test('where narrows an all rule to the listed codes', () => {
  const rules = [{ kind: 'all', where: { field: 'category', values: ['GUIDE', 'MARKETING'] } }];
  assert.deepEqual(ids(rules, rep), ['g', 'm']);
  assert.deepEqual(accessPredicate(rules, rep), { kind: 'anyOf', terms: [{ field: 'category', values: ['GUIDE', 'MARKETING'] }] });
});

test('a where rule with a permission counts through the permission sets too', () => {
  const rules = [
    { kind: 'all', where: { field: 'category', values: ['GUIDE', 'MARKETING'] } },
    { kind: 'all', where: { field: 'category', values: ['PRICE_LIST'] }, permission: 'sales_material.price_list.read' },
  ];
  assert.deepEqual(ids(rules, rep), ['g', 'm']);
  const granted = { ...rep, grants: { sets: [{ key: 's', objects: {}, fields: {}, actions: { 'sales_material.price_list.read': true } }] } };
  assert.deepEqual(ids(rules, granted), ['g', 'p', 'm']);
  const restricted = { ...granted, grants: { ...granted.grants, restrictions: [{ key: 'r', objects: {}, fields: {}, actions: { 'sales_material.price_list.read': true } }] } };
  assert.deepEqual(ids(rules, restricted), ['g', 'm']);
});

test('read-only rules read but do not write', () => {
  const rules = [{ kind: 'own', ownerField: 'owner' }, { kind: 'all', readOnly: true }];
  assert.deepEqual(ids(rules, rep), ['g', 'p', 'm']);
  assert.deepEqual(ids(writeRules(rules), rep), ['g']);
  assert.deepEqual(accessPredicate(writeRules([{ kind: 'all', readOnly: true }]), rep), { kind: 'none' });
});
