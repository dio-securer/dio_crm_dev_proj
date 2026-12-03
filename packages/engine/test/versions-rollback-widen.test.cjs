// F12-7: a one-step rollback checks widenings of access again. Going back to a version that grants more than the published
// one is refused unless the publisher acknowledges exactly those widenings; going back to a narrower version needs nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AdminVersions, MetadataVersions, memoryVersionStore, VersionError } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const ACCESS = 'metadata/objects/lead/access.json';
const ORG = 'metadata/security/org/';
const narrow = () => editJson(readMetadata().filter(f => !f.path.startsWith(ORG)), ACCESS, d => { d.rules = d.rules.filter(r => r.kind !== 'subtree'); });
function service() {
  let n = 0;
  const store = memoryVersionStore();
  return { store, svc: new MetadataVersions(store, () => `2026-12-03T00:00:${String(n++).padStart(2, '0')}Z`) };
}
const rejects = (p, code, more = () => true) => assert.rejects(p, e => e instanceof VersionError && e.code === code && more(e));

/** Wide published first, then narrow on top: rolling back goes back to the wide one. */
async function wideThenNarrow() {
  const { store, svc } = service();
  const wide = (await svc.publish(await svc.stage(readMetadata(), 'owner'), 'owner')).id;
  const narrowId = (await svc.publish(await svc.stage(narrow(), 'owner'), 'owner')).id;
  return { store, svc, wide, narrowId };
}

test('a rollback to a version that widens access is refused and names each widening', async () => {
  const { svc, narrowId } = await wideThenNarrow();
  await rejects(svc.rollback('owner'), 'INCOMPATIBLE', e => e.widenings.length === 8 && e.issues.every(i => /^D0[578]_/.test(i.code)));
  assert.equal((await svc.published()).id, narrowId);
});

test('acknowledging exactly those widenings rolls back, and the event records who accepted what', async () => {
  const { store, svc, wide, narrowId } = await wideThenNarrow();
  const refusal = await svc.rollback('owner').then(() => null, e => e);
  const v = await svc.rollback('approver', { acknowledged: refusal.widenings });
  assert.equal(v.id, wide);
  const event = store.snapshot().events.find(e => e.action === 'rollback' && e.versionId === narrowId);
  assert.equal(event.actor, 'approver');
  assert.deepEqual(event.acknowledged, refusal.widenings);
});

test('a partial or unmatched acknowledgement is refused', async () => {
  const { svc } = await wideThenNarrow();
  const refusal = await svc.rollback('owner').then(() => null, e => e);
  await rejects(svc.rollback('owner', { acknowledged: refusal.widenings.slice(1) }), 'INCOMPATIBLE', e => e.widenings.length === 1);
  await rejects(svc.rollback('owner', { acknowledged: [...refusal.widenings, { file: ACCESS, to: { kind: 'all' } }] }), 'BAD_ACKNOWLEDGEMENT');
  await rejects(svc.rollback('owner', { acknowledged: 'all' }), 'BAD_ACKNOWLEDGEMENT');
});

test('a rollback to a narrower version needs no acknowledgement, and none is accepted', async () => {
  const { svc } = service();
  const first = (await svc.publish(await svc.stage(narrow(), 'owner'), 'owner')).id;
  const wide = await svc.stage(readMetadata(), 'owner');
  const refusal = await svc.publish(wide, 'owner').then(() => null, e => e);
  await svc.publish(wide, 'owner', { acknowledged: refusal.widenings });
  await rejects(svc.rollback('owner', { acknowledged: refusal.widenings }), 'BAD_ACKNOWLEDGEMENT');
  assert.equal((await svc.rollback('owner')).id, first);
});

test('the admin passes the acknowledgement on after the publish permission', async () => {
  const { svc } = await wideThenNarrow();
  const admin = new AdminVersions(svc);
  const refusal = await svc.rollback('owner').then(() => null, e => e);
  await rejects(admin.rollback({ userId: 'x', permissions: ['config.edit'] }, { acknowledged: refusal.widenings }), 'FORBIDDEN');
  const v = await admin.rollback({ userId: 'x', permissions: ['config.publish.scope'] }, { acknowledged: refusal.widenings });
  assert.equal(v.status, 'published');
});
