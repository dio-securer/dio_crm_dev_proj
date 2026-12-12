// F17-3: target periods, results per user and unit, and the home screen summary.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { periodOf, actualsOf, unitsSeenBy, targetSummary, rateOf } = require('../dist');

test('a month or quarter holds the day; days left count today and stop at zero', () => {
  assert.deepEqual(periodOf('MONTH', '2026-02-14', '2026-02-27'), { type: 'MONTH', from: '2026-02-01', to: '2026-02-28', days: 28, daysLeft: 2 });
  assert.deepEqual(periodOf('MONTH', '2028-02-01', '2028-01-15'), { type: 'MONTH', from: '2028-02-01', to: '2028-02-29', days: 29, daysLeft: 29 });
  assert.deepEqual(periodOf('QUARTER', '2026-12-31', '2027-01-01'), { type: 'QUARTER', from: '2026-10-01', to: '2026-12-31', days: 92, daysLeft: 0 });
  assert.equal(periodOf('MONTH', '2026-02-30', '2026-02-01'), undefined);
  assert.equal(periodOf('MONTH', '2026-2-1', '2026-02-01'), undefined);
});

const chart = { units: [{ id: 'dom', headUserId: 'h0' }, { id: 'gn', parentId: 'dom', headUserId: 'h1' }, { id: 'jn', parentId: 'dom' }],
  members: [{ userId: 'a', unitId: 'gn' }, { userId: 'b', unitId: 'jn' }, { userId: 'h0', unitId: 'dom' }] };

test('results add up per user, per unit with the units below it, and for the company (rows without owner too)', () => {
  const r = actualsOf([{ owner: 'a', amount: 10 }, { owner: 'a', amount: 5 }, { owner: 'b', amount: 7 }, { owner: null, amount: 3 }, { owner: 'x', amount: 1 }], chart);
  assert.equal(r.total, 26);
  assert.deepEqual([...r.byUser], [['a', 15], ['b', 7], ['x', 1]]);
  assert.deepEqual([...r.byUnit], [['dom', 22], ['gn', 15], ['jn', 7]]);
  assert.deepEqual([...unitsSeenBy(chart, 'h0', false)].sort(), ['dom', 'gn', 'jn']);
  assert.deepEqual([...unitsSeenBy(chart, 'a', false)], ['gn']);
  assert.equal(unitsSeenBy(chart, 'a', true), 'all');
  assert.equal(rateOf(5, 0), null);
  assert.equal(rateOf(1, 3), 33.3);
});

test('the summary ranks unit targets by rate and shows each actor their own line', () => {
  const period = periodOf('MONTH', '2026-12-01', '2026-12-01');
  const targets = [{ id: '1', name: 'Co', level: 'COMPANY', unitId: null, userId: null, amount: 100 },
    { id: '2', name: 'GN', level: 'UNIT', unitId: 'gn', userId: null, amount: 30 }, { id: '3', name: 'JN', level: 'UNIT', unitId: 'jn', userId: null, amount: 10 },
    { id: '4', name: 'A', level: 'USER', unitId: null, userId: 'a', amount: 20 }];
  const rows = [{ owner: 'a', amount: 15 }, { owner: 'b', amount: 7 }];
  const s = targetSummary({ period, targets, rows, chart, userId: 'a', allUnits: false });
  assert.deepEqual(s.company, { target: 100, actual: 22, rate: 22, targetId: '1' });
  assert.deepEqual(s.me, { target: 20, actual: 15, rate: 75, targetId: '4', userId: 'a' });
  assert.deepEqual(s.units.map(u => [u.unitId, u.rate, u.rank]), [['gn', 50, 2]]);
  assert.deepEqual(targetSummary({ period, targets, rows, chart, userId: 'z', allUnits: true }).units.map(u => [u.unitId, u.rank]), [['jn', 1], ['gn', 2]]);
});
