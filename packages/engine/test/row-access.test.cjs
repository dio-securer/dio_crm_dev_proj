// Row-level access evaluator: rule kinds, permission gates, OR, closed default, predicate == row check.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canAccessRow, filterRows, accessPredicate, matchesPredicate } = require('../dist');

const actor = { userId: 'u1', memberIds: ['u2', 'u3'], unitIds: ['east'], permissions: ['lead.read_all'] };
const rows = [
  { id: 'a', owner_id: 'u1', unit_id: 'west' },
  { id: 'b', owner_id: 'u2', unit_id: 'west' },
  { id: 'c', owner_id: 'u9', unit_id: 'east' },
  { id: 'd', owner_id: 'u9', unit_id: 'west' },
  { id: 'e', unit_id: 'west' },
];
const ids = (rules, who = actor) => filterRows(rules, who, rows).map(r => r.id);

test('no rule and none rule deny everything', () => {
  assert.deepEqual(ids([]), []);
  assert.deepEqual(ids([{ kind: 'none' }]), []);
  assert.deepEqual(accessPredicate([], actor), { kind: 'none' });
});

test('each rule kind', () => {
  assert.deepEqual(ids([{ kind: 'own', ownerField: 'owner_id' }]), ['a']);
  assert.deepEqual(ids([{ kind: 'members', ownerField: 'owner_id' }]), ['b']);
  assert.deepEqual(ids([{ kind: 'unit', unitField: 'unit_id' }]), ['c']);
  assert.deepEqual(ids([{ kind: 'all' }]), ['a', 'b', 'c', 'd', 'e']);
});

test('rules are ORed and merged per field', () => {
  const rules = [{ kind: 'own', ownerField: 'owner_id' }, { kind: 'members', ownerField: 'owner_id' }, { kind: 'unit', unitField: 'unit_id' }];
  assert.deepEqual(ids(rules), ['a', 'b', 'c']);
  assert.deepEqual(accessPredicate(rules, actor), {
    kind: 'anyOf', terms: [{ field: 'owner_id', values: ['u1', 'u2', 'u3'] }, { field: 'unit_id', values: ['east'] }],
  });
});

test('a permission gate turns a rule on only for actors who hold it', () => {
  const rules = [{ kind: 'own', ownerField: 'owner_id' }, { kind: 'all', permission: 'lead.read_all' }];
  assert.deepEqual(ids(rules), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(ids(rules, { ...actor, permissions: [] }), ['a']);
});

test('missing member or unit lists and non-string values never match', () => {
  const bare = { userId: 'u1', permissions: [] };
  assert.deepEqual(ids([{ kind: 'members', ownerField: 'owner_id' }, { kind: 'unit', unitField: 'unit_id' }], bare), []);
  assert.equal(canAccessRow([{ kind: 'own', ownerField: 'owner_id' }], actor, { owner_id: ['u1'] }), false);
});

test('predicate and row check agree on every row', () => {
  const ruleSets = [[], [{ kind: 'all' }], [{ kind: 'own', ownerField: 'owner_id' }, { kind: 'unit', unitField: 'unit_id' }],
    [{ kind: 'members', ownerField: 'owner_id', permission: 'x' }], [{ kind: 'all', permission: 'lead.read_all' }]];
  for (const who of [actor, { userId: 'u1', permissions: [] }]) for (const rules of ruleSets) for (const row of rows) {
    assert.equal(canAccessRow(rules, who, row), matchesPredicate(accessPredicate(rules, who), row));
  }
});

test('a gated all rule does not open rows for an actor without the permission', () => {
  const gated = [{ kind: 'all', permission: 'lead.read_all' }];
  const nobody = { userId: 'u1', permissions: [] };
  assert.equal(canAccessRow(gated, nobody, rows[0]), false);
  assert.equal(canAccessRow(gated, actor, rows[3]), true);
  assert.deepEqual(accessPredicate(gated, nobody), { kind: 'none' });
  for (const row of rows) assert.equal(canAccessRow(gated, nobody, row), matchesPredicate(accessPredicate(gated, nobody), row));
});

test('rules use the field names they name', () => {
  const r = [{ kind: 'own', ownerField: 'created_by' }, { kind: 'unit', unitField: 'branch' }];
  assert.equal(canAccessRow(r, actor, { created_by: 'u1' }), true);
  assert.equal(canAccessRow(r, actor, { owner_id: 'u1', unit_id: 'east' }), false);
  assert.equal(canAccessRow(r, actor, { branch: 'east' }), true);
  assert.equal(canAccessRow([{ kind: 'members', ownerField: 'rep' }], actor, { rep: 'u2' }), true);
});

test('a gated rule that does not apply does not stop later rules', () => {
  const r = [{ kind: 'all', permission: 'missing' }, { kind: 'own', ownerField: 'owner_id' }];
  assert.deepEqual(ids(r), ['a']);
});

test('empty value lists become none and values are sorted', () => {
  const bare = { userId: 'u1', permissions: [] };
  assert.deepEqual(accessPredicate([{ kind: 'members', ownerField: 'owner_id' }, { kind: 'unit', unitField: 'unit_id' }], bare), { kind: 'none' });
  const who = { userId: 'u5', memberIds: ['u9', 'u2'], permissions: [] };
  assert.deepEqual(accessPredicate([{ kind: 'own', ownerField: 'o' }, { kind: 'members', ownerField: 'o' }], who),
    { kind: 'anyOf', terms: [{ field: 'o', values: ['u2', 'u5', 'u9'] }] });
});

test('GUID owner ids match in either case: uppercase chart ids open lowercase owner rows (F3)', () => {
  const { withHierarchy } = require('../dist');
  const head = 'AAAAAAAA-0000-0000-0000-000000000001', rep = 'BBBBBBBB-0000-0000-0000-000000000002';
  const chart = { units: [{ id: 'r', headUserId: head }], members: [{ userId: rep, unitId: 'r' }] };
  const who = withHierarchy({ userId: head, permissions: [] }, chart);
  const rules = [{ kind: 'subtree', ownerField: 'owner' }];
  assert.equal(canAccessRow(rules, who, { owner: rep.toLowerCase() }), true);
  assert.equal(canAccessRow(rules, who, { owner: rep }), true);
  assert.equal(canAccessRow(rules, who, { owner: 'bbbbbbbb-0000-0000-0000-000000000003' }), false);
  assert.equal(canAccessRow([{ kind: 'own', ownerField: 'owner' }], { userId: 'Ab', permissions: [] }, { owner: 'ab' }), false);
  assert.deepEqual(accessPredicate(rules, who), { kind: 'anyOf', terms: [{ field: 'owner', values: [rep, rep.toLowerCase()] }] });
});
