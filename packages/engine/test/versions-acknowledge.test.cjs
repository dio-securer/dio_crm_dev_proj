// Publishing a widening of access (D05, D07, D08): refused unless the publisher acknowledges exactly that widening.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AdminVersions, MetadataVersions, memoryVersionStore, VersionError } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const ACCESS = 'metadata/objects/lead/access.json';
const ORG = 'metadata/security/org/';
/** The settings before the org chart and the subtree rule: publishing the repository settings on top widens access. */
const narrow = () => editJson(readMetadata().filter(f => !f.path.startsWith(ORG)), ACCESS, d => { d.rules = d.rules.filter(r => r.kind !== 'subtree'); });
async function setup() {
  let n = 0;
  const store = memoryVersionStore();
  const svc = new MetadataVersions(store, () => `2026-11-29T00:00:${String(n++).padStart(2, '0')}Z`);
  const v1 = (await svc.publish(await svc.stage(narrow(), 'owner'), 'owner')).id;
  const wide = await svc.stage(readMetadata(), 'owner');
  const refusal = await svc.publish(wide, 'owner').then(() => null, e => e);
  return { store, svc, v1, wide, refusal };
}
const rejects = (p, code, more = () => true) => assert.rejects(p, e => e instanceof VersionError && e.code === code && more(e));
const key = w => JSON.stringify([w.file, Object.entries(w.to).sort()]);

test('a widening publish is refused and names each widening exactly', async () => {
  const { refusal } = await setup();
  assert.equal(refusal.code, 'INCOMPATIBLE');
  assert.deepEqual(refusal.issues.map(i => i.code).sort(), ['D05_ACCESS_WIDENED', ...Array(7).fill('D07_ORG_WIDENED')]);
  assert.equal(refusal.widenings.length, 8);
  assert.deepEqual(refusal.widenings[0], { file: ACCESS, to: { kind: 'subtree', ownerField: 'owner_name' } });
  assert.ok(refusal.widenings.slice(1).every(w => w.file === `${ORG}virtual_domestic_sales.json` && w.to.kind === 'org-widened' && w.to.companyId === '-1'));
});

test('the refused widenings are the ones declared in guard-raises.json for a person to approve', async () => {
  const { refusal } = await setup();
  const raises = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../guard-raises.json'), 'utf8')).raises;
  // Only declarations of the files this publish widens (access.json, the org chart) belong to this scenario; a later
  // change may declare widenings of other files (F3-5: role grants in profiles.json) without touching these.
  const files = new Set(refusal.widenings.map(w => w.file));
  const declared = new Set(raises.filter(r => r.rule === 'P6' && files.has(r.file)).map(key));
  // The file may be emptied after the merge; while it has P6 entries for these files, every widening of this publish is among them.
  if (declared.size) for (const w of refusal.widenings) assert.ok(declared.has(key(w)), key(w));
});

test('acknowledging exactly the refused widenings publishes, and the event records who accepted what', async () => {
  const { store, svc, v1, wide, refusal } = await setup();
  const acknowledged = structuredClone(refusal.widenings);
  const v = await svc.publish(wide, 'approver', { acknowledged });
  assert.equal(v.status, 'published');
  assert.equal(v.previousId, v1);
  const event = store.snapshot().events.find(e => e.action === 'publish' && e.versionId === wide);
  assert.equal(event.actor, 'approver');
  assert.deepEqual(event.acknowledged, refusal.widenings);
  acknowledged[0].to.kind = 'all';
  assert.equal(store.snapshot().events.find(e => e.versionId === wide && e.action === 'publish').acknowledged[0].to.kind, 'subtree');
  // A publish without widenings records no acknowledgement.
  assert.ok(store.snapshot().events.filter(e => e.versionId !== wide).every(e => e.acknowledged === undefined));
});

test('a partial list is refused and lists what is still open', async () => {
  const { store, svc, wide, refusal } = await setup();
  const before = store.snapshot();
  await rejects(svc.publish(wide, 'owner', { acknowledged: refusal.widenings.slice(0, 5) }), 'INCOMPATIBLE',
    e => e.issues.length === 3 && e.widenings.length === 3 && e.widenings.every((w, i) => key(w) === key(refusal.widenings[5 + i])));
  assert.deepEqual(store.snapshot(), before);
});

test('an entry that matches nothing is refused, even beside a complete list', async () => {
  const { store, svc, wide, refusal } = await setup();
  const before = store.snapshot();
  const extra = { file: ACCESS, to: { kind: 'all' } };
  await rejects(svc.publish(wide, 'owner', { acknowledged: [...refusal.widenings, extra] }), 'BAD_ACKNOWLEDGEMENT', e => e.widenings.length === 1 && key(e.widenings[0]) === key(extra));
  const twice = [...refusal.widenings, refusal.widenings[0]];
  await rejects(svc.publish(wide, 'owner', { acknowledged: twice }), 'BAD_ACKNOWLEDGEMENT');
  assert.deepEqual(store.snapshot(), before);
});

test('another company, another user or another gained list does not match', async () => {
  const { store, svc, wide, refusal } = await setup();
  const before = store.snapshot();
  const change = (i, edit) => refusal.widenings.map((w, n) => { const c = structuredClone(w); if (n === i) edit(c); return c; });
  const tries = [
    change(1, w => { w.to.companyId = '7'; }),
    change(1, w => { w.to.gained = `${w.to.gained}, v-sales-gangnam-1`; }),
    change(7, w => { w.to.gained = w.to.gained.split(', ').slice(1).join(', '); }),
    change(1, w => { w.to.user = 'v-dom-head-2'; }),
    change(1, w => { w.file = `${ORG}other_chart.json`; }),
    change(0, w => { w.to.ownerField = 'hospital_name'; }),
    change(0, w => { w.to.permission = 'lead.read'; }),
  ];
  for (const acknowledged of tries) await rejects(svc.publish(wide, 'owner', { acknowledged }), 'BAD_ACKNOWLEDGEMENT', e => e.widenings.length === 1);
  assert.deepEqual(store.snapshot(), before);
});

test('an undeclared widening stays refused whatever else is acknowledged', async () => {
  const { svc, refusal } = await setup();
  const all = await svc.stage(editJson(readMetadata(), ACCESS, d => { d.rules = [{ kind: 'all' }]; }), 'owner');
  await rejects(svc.publish(all, 'owner'), 'INCOMPATIBLE', e => e.widenings.some(w => w.to.kind === 'all'));
  // The declared entries are for the subtree rule and the chart; the subtree entry now matches nothing.
  await rejects(svc.publish(all, 'owner', { acknowledged: refusal.widenings }), 'BAD_ACKNOWLEDGEMENT');
  await rejects(svc.publish(all, 'owner', { acknowledged: refusal.widenings.slice(1) }), 'INCOMPATIBLE', e => e.widenings.length === 1 && e.widenings[0].to.kind === 'all');
});

test('what is not a widening can never be acknowledged', async () => {
  const { svc } = await setup();
  const files = editJson(narrow(), 'metadata/objects/lead/fields.json', d => { d.fields.find(f => f.key === 'keyman_major').type = 'integer'; });
  const id = await svc.stage(files, 'owner');
  const refusal = await svc.publish(id, 'owner').then(() => null, e => e);
  assert.equal(refusal.code, 'INCOMPATIBLE');
  assert.deepEqual(refusal.issues.map(i => i.code), ['D03_TYPE_CHANGED']);
  assert.deepEqual(refusal.widenings, []);
  const issue = refusal.issues[0];
  const made = [{ file: ACCESS, to: { kind: issue.code, path: issue.path } }, { file: 'metadata/security/profiles.json', to: { kind: 'grant-widened', role: '*', gained: issue.path } }];
  for (const entry of made) await rejects(svc.publish(id, 'owner', { acknowledged: [entry] }), 'BAD_ACKNOWLEDGEMENT');
});

test('malformed acknowledgements are refused before anything is read', async () => {
  const { store, svc, wide } = await setup();
  const before = store.snapshot();
  const bad = [null, 'all', {}, [null], ['x'], [{}], [{ file: ACCESS }], [{ file: ACCESS, to: {} }], [{ file: ACCESS, to: { kind: 1 } }], [{ file: ACCESS, to: { kind: ['subtree'] } }],
    [{ file: ACCESS, to: { kind: 'all' }, extra: 1 }], [{ file: 'metadata/objects/lead/fields.json', to: { kind: 'all' } }], [{ file: '../guard-raises.json', to: { kind: 'all' } }],
    [{ file: ACCESS, to: { 'ki nd': 'all' } }], Array(201).fill({ file: ACCESS, to: { kind: 'all' } })];
  for (const acknowledged of bad) await rejects(svc.publish(wide, 'owner', { acknowledged }), 'BAD_ACKNOWLEDGEMENT');
  assert.deepEqual(store.snapshot(), before);
});

test('the first publish has nothing to acknowledge', async () => {
  const svc = new MetadataVersions(memoryVersionStore(), () => 'T');
  const id = await svc.stage(readMetadata(), 'owner');
  await rejects(svc.publish(id, 'owner', { acknowledged: [{ file: ACCESS, to: { kind: 'all' } }] }), 'BAD_ACKNOWLEDGEMENT');
  assert.equal((await svc.publish(id, 'owner', { acknowledged: [] })).status, 'published');
});

test('rollback after an acknowledged publish returns to the narrow version and needs no acknowledgement', async () => {
  const { store, svc, v1, wide, refusal } = await setup();
  await svc.publish(wide, 'owner', { acknowledged: refusal.widenings });
  assert.equal((await svc.rollback('owner')).id, v1);
  assert.equal(store.snapshot().pointer, v1);
  assert.deepEqual(store.snapshot().events.slice(-2).map(e => [e.action, e.acknowledged]), [['rollback', undefined], ['restore', undefined]]);
  // The widening has to be acknowledged again to come back.
  const again = await svc.stage(readMetadata(), 'owner');
  await rejects(svc.publish(again, 'owner'), 'INCOMPATIBLE', e => e.widenings.length === 8);
});

test('only an admin with the platform publish permission can acknowledge', async () => {
  const { store, svc, wide, refusal } = await setup();
  const admin = new AdminVersions(svc), before = store.snapshot();
  const acknowledged = refusal.widenings;
  for (const permissions of [[], ['config.edit'], ['config.edit', 'config.publish']]) {
    await rejects(admin.publish(wide, { userId: 'u', permissions }, { acknowledged }), 'FORBIDDEN');
    await rejects(admin.publish(wide, { userId: 'u', permissions }, { acknowledged: 'broken' }), 'FORBIDDEN');
  }
  assert.deepEqual(store.snapshot(), before);
  await rejects(admin.publish(wide, { userId: 'ad', permissions: ['config.publish.scope'] }), 'INCOMPATIBLE');
  assert.equal((await admin.publish(wide, { userId: 'ad', permissions: ['config.publish.scope'] }, { acknowledged })).status, 'published');
  assert.equal(store.snapshot().events.at(-1).actor, 'ad');
});
