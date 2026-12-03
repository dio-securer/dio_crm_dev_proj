// The code editor (F11-4): the groups with their locks and uses, one group's values with both labels, staging a change list
// (add a value with labels, turn one off, reorder, rename), every refusal (removing a value, workflow states, regions, wrong
// codes or labels), STALE_BASE, changed files, and the engine refusing a value turned off while it still reads old records.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CodeAdmin, FieldEditError, MetadataVersions, VersionError, loadRuntimeModel, memoryVersionStore, validateWrite } = require('../dist');
const { readMetadata, readJson } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new CodeAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof FieldEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}${r.detail ? ` ${r.detail}` : ''}`); } assert.fail('not refused'); };
const values = async (admin, group) => (await admin.group(group, ADMIN)).values;

test('index and group: locks, uses and values with both labels; admins only', async () => {
  const { admin, v1 } = await setup();
  const idx = await admin.index(ADMIN);
  const g = k => idx.groups.find(x => x.key === k);
  assert.equal(g('lead_status').lock, 'workflow');
  assert.equal(g('region_sido').lock, 'region');
  assert.equal(g('region_sigungu').lock, 'region');
  assert.equal(g('opportunity_stage').lock, undefined);
  assert.deepEqual(g('opportunity_stage').uses, ['opportunity.stage']);
  assert.equal(idx.publishedVersionId, v1);
  const stage = await admin.group('opportunity_stage', ADMIN);
  assert.deepEqual(stage.values.map(v => v.code), ['DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']);
  assert.ok(stage.values.every(v => v.labels['ko-KR'] && v.labels['en-US'] && v.active));
  await rejects(admin.index({ userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
  await rejects(admin.group('nope', ADMIN), 'NOT_FOUND');
});

test('stage: add with labels, turn off, reorder, rename; the new version reads them; an old code is still read', async () => {
  const s = await setup();
  const old = await values(s.admin, 'opportunity_stage');
  const next = [{ code: 'QUALIFY', labels: L('Qualify-ko', 'Qualify') }, ...old.map(v => (v.code === 'NEGOTIATION' ? { ...v, active: false } : v.code === 'WON' ? { ...v, labels: L('Won-ko', 'Won deal') } : v))];
  const { id } = await s.admin.stage({ changes: [{ group: 'opportunity_stage', values: next }], baseVersionId: s.v1 }, ADMIN);
  const changed = (await s.admin.changedFiles(id, ADMIN)).map(f => f.path);
  assert.deepEqual(changed, ['metadata/codes/opportunity_stage.json', 'metadata/terms/en-US/opportunity.json', 'metadata/terms/ko-KR/opportunity.json']);
  await s.versions.publish(id, 'ad');
  const now = await values(s.admin, 'opportunity_stage');
  assert.deepEqual(now.map(v => `${v.code}:${v.active}`), ['QUALIFY:true', 'DISCOVERY:true', 'PROPOSAL:true', 'NEGOTIATION:false', 'WON:true', 'LOST:true']);
  assert.deepEqual(now.find(v => v.code === 'WON').labels, L('Won-ko', 'Won deal'));
  const code = readJson((await s.versions.published()).files, 'metadata/codes/opportunity_stage.json');
  assert.equal(code.values.find(v => v.code === 'QUALIFY').labelKey, 'opportunity.stage.QUALIFY');
  // A value turned off is refused for new saves; the stored record keeps it.
  const model = loadRuntimeModel((await s.versions.published()).files).model;
  const write = stage => validateWrite(model, 'opportunity', { name: 'O', account: '1', stage }, 'create');
  assert.deepEqual(write('QUALIFY').errors ?? [], []);
  assert.deepEqual(write('NEGOTIATION').errors, [{ code: 'BAD_ENUM', field: 'stage' }]);
  assert.ok(model.codeValues('opportunity_stage').some(c => c.code === 'NEGOTIATION'));
});

test('refusals: a removed value, read-only groups, wrong codes and labels, twice, unknown; STALE_BASE', async () => {
  const s = await setup();
  const old = await values(s.admin, 'opportunity_stage');
  const stage = changes => s.admin.stage({ changes, baseVersionId: s.v1 }, ADMIN);
  assert.deepEqual(await reasons(stage([{ group: 'opportunity_stage', values: old.slice(1) }])), ['OPTION_REMOVED [#0]/values DISCOVERY']);
  assert.deepEqual(await reasons(stage([{ group: 'lead_status', values: await values(s.admin, 'lead_status') }])), ['CODES_READ_ONLY [#0]/group lead_status:workflow']);
  assert.deepEqual(await reasons(stage([{ group: 'region_sido', values: await values(s.admin, 'region_sido') }])), ['CODES_READ_ONLY [#0]/group region_sido:region']);
  assert.deepEqual(await reasons(stage([{ group: 'opportunity_stage', values: [...old, { code: 'bad', labels: L('a', 'b') }] }])), ['OPTION_CODE [#0]/values[#5] bad']);
  assert.deepEqual(await reasons(stage([{ group: 'opportunity_stage', values: [...old, { code: 'NEW_ONE', labels: { 'ko-KR': 'a' } }] }])), ['LABEL [#0]/values[#5]/labels']);
  assert.deepEqual(await reasons(stage([{ group: 'opportunity_stage', values: old }, { group: 'opportunity_stage', values: old }])), ['TWICE [#1]/group opportunity_stage']);
  assert.deepEqual(await reasons(stage([{ group: 'nope', values: old }])), ['NOT_FOUND [#0]/group nope']);
  assert.deepEqual(await reasons(stage([])), ['SCHEMA /']);
  const { id } = await stage([{ group: 'opportunity_stage', values: old.map(v => ({ ...v, active: v.code !== 'LOST' })) }]);
  await s.versions.publish(id, 'ad');
  await rejects(stage([{ group: 'opportunity_stage', values: old }]), 'STALE_BASE');
});
