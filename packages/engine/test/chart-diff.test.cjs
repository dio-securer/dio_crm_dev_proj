// F3-2: who sees more people after a chart change from the ERP import, and the approved chart replacing the metadata one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');
const { chart } = require('./virtual-org.cjs');

const clone = c => JSON.parse(JSON.stringify(c));

test('the same chart widens nobody; a first chart widens every head', () => {
  assert.deepEqual(e.chartWidenings(chart, clone(chart)), []);
  const first = e.chartWidenings(undefined, chart);
  const heads = [...new Set(chart.units.filter(u => u.headUserId).map(u => u.headUserId))].sort();
  assert.deepEqual(first.map(w => w.user), heads);
});

test('moving a member into another branch widens that branch head; removing one widens nobody', () => {
  const moved = clone(chart), m = moved.members.find(x => x.unitId !== moved.members[0].unitId);
  const from = m.unitId; m.unitId = moved.members[0].unitId;
  const w = e.chartWidenings(chart, moved);
  assert.ok(w.length >= 1 && w.every(x => x.gained.includes(m.userId)));
  assert.ok(!w.some(x => moved.units.find(u => u.id === from && u.headUserId === x.user)));
  const removed = clone(chart); removed.members.pop();
  assert.deepEqual(e.chartWidenings(chart, removed), []);
});

test('making someone a head is a widening', () => {
  const c = clone(chart), unit = c.units.find(u => u.parentId !== undefined), m = c.members[0];
  unit.headUserId = m.userId;
  assert.ok(e.chartWidenings(chart, c).some(w => w.user === m.userId));
});

test('secureActor uses the approved chart instead of the metadata chart when one is given', () => {
  const bundle = e.loadRuntimeModel(readMetadata()).model.bundle;
  const head = chart.units.find(u => u.parentId === undefined).headUserId;
  const viaChart = e.secureActor({ userId: head, permissions: [], roles: [] }, bundle, -1, chart);
  assert.deepEqual(viaChart.subtreeIds, e.hierarchyScope(chart, head).memberIds);
  const metaHead = bundle.orgCharts.find(c => c.companyId === -1).units.find(u => !u.parentId).headUserId;
  const viaMeta = e.secureActor({ userId: metaHead, permissions: [], roles: [] }, bundle, -1);
  assert.ok(viaMeta.subtreeIds.length > 0);
  const replaced = e.secureActor({ userId: metaHead, permissions: [], roles: [] }, bundle, -1, chart);
  assert.deepEqual(replaced.subtreeIds, []);
});
