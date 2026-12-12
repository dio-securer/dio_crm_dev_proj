// F17-4: the days and people of the visit statistics.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { daysBefore, daysBetween, lastMonths, membersUnder } = require('../dist');

test('days before and between are calendar days in UTC', () => {
  assert.equal(daysBefore('2026-03-01', 30), '2026-01-30');
  assert.equal(daysBefore('2026-02-30', 1), undefined);
  assert.equal(daysBetween('2026-11-30', '2026-12-10'), 10);
  assert.equal(daysBetween('2026-12-10', '2026-12-09'), -1);
  assert.equal(daysBetween('x', '2026-12-09'), undefined);
});

test('the last twelve months end with the month of today', () => {
  const r = lastMonths('2026-02-14', 12);
  assert.equal(r.from, '2025-03-01');
  assert.deepEqual([r.months[0], r.months[11], r.months.length], ['2025-03', '2026-02', 12]);
  assert.equal(lastMonths('2026-02-14', 0), undefined);
});

test('the members of a unit include those of the units below it', () => {
  const chart = { units: [{ id: 'dom' }, { id: 'gn', parentId: 'dom' }, { id: 'jn', parentId: 'dom' }],
    members: [{ userId: 'b', unitId: 'gn' }, { userId: 'a', unitId: 'jn' }, { userId: 'h', unitId: 'dom' }, { userId: 'a', unitId: 'gn' }] };
  assert.deepEqual(membersUnder(chart, 'dom'), ['a', 'b', 'h']);
  assert.deepEqual(membersUnder(chart, 'gn'), ['a', 'b']);
  assert.deepEqual(membersUnder(chart, 'zz'), []);
  assert.deepEqual(membersUnder(undefined, 'gn'), []);
});
