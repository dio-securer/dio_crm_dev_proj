// The field editor (F8-1): read, the change list applied to the published files (add, label, optional, length, options,
// hide, show), every refusal with its reason, the comparison with the published version, STALE_BASE, changed files, and
// the engine refusing a value for a hidden field (FIELD_RETIRED).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldAdmin, FieldEditError, MetadataVersions, VersionError, buildUiModel, loadRuntimeModel, memoryVersionStore, validateWrite } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
const SOURCE = { op: 'add', field: { key: 'visit_source', type: 'enum' }, labels: L('source ko', 'Inflow source'),
  options: [{ code: 'REFERRAL', labels: L('ref ko', 'Referral') }, { code: 'WEB', labels: L('web ko', 'Web') }],
  place: [{ screen: 'create', section: 'info' }, { screen: 'detail', section: 'info' }] };
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new FieldAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof FieldEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}${r.detail ? ` ${r.detail}` : ''}`); } assert.fail('not refused'); };
const stagePublish = async (s, changes) => { const { id } = await s.admin.stage('lead', { changes, baseVersionId: (await s.versions.published()).id }, ADMIN); await s.versions.publish(id, 'ad'); return id; };
const modelOf = async versions => loadRuntimeModel((await versions.published()).files).model;
const json = (files, path) => JSON.parse(files.find(f => f.path === path).content);

test('read: fields with both labels, choices, uses and the workflow state; screens with sections; admins only', async () => {
  const { admin, v1 } = await setup();
  const m = await admin.read('lead', ADMIN, 'en-US');
  const f = k => m.fields.find(x => x.key === k);
  assert.equal(f('status').workflowState, true);
  assert.ok(f('status').options.some(o => o.code === 'CONVERTED' && o.labels['en-US']));
  assert.ok(f('owner_name').uses.some(u => u.includes('access')));
  assert.deepEqual(f('keyman_school').uses, []);
  assert.equal(f('updated_at').system, true);
  assert.ok(m.screens.find(s => s.key === 'detail').sections.some(s => s.id === 'info'));
  assert.equal(m.publishedVersionId, v1);
  assert.deepEqual(m.locales, ['ko-KR', 'en-US']);
  assert.ok((await admin.objects(ADMIN)).some(o => o.object === 'account'));
  await rejects(admin.read('lead', { userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
  await rejects(admin.read('nothing', ADMIN), 'NOT_FOUND');
});

test('add: a choice field with its code group, labels and places; publish; the engine takes its values', async () => {
  const s = await setup();
  const { id, notes } = await s.admin.stage('lead', { changes: [SOURCE], baseVersionId: s.v1, note: 't' }, ADMIN);
  assert.deepEqual(notes, []);
  const v = await s.versions.version(id);
  assert.equal(v.baseId, s.v1);
  const def = json(v.files, 'metadata/objects/lead/fields.json').fields.find(f => f.key === 'visit_source');
  assert.deepEqual(def, { aliases: [], enumCodeGroup: 'lead_visit_source', key: 'visit_source', labelKey: 'lead.field.visit_source', required: false, system: false, type: 'enum' });
  assert.deepEqual(json(v.files, 'metadata/codes/lead_visit_source.json').values.map(x => [x.code, x.order, x.labelKey]), [['REFERRAL', 0, 'lead.visit_source.REFERRAL'], ['WEB', 1, 'lead.visit_source.WEB']]);
  assert.equal(json(v.files, 'metadata/terms/en-US/lead.json')['lead.visit_source.WEB'], 'Web');
  const placed = json(v.files, 'metadata/objects/lead/screens/detail.json').fields.fields.filter(f => f.sectionId === 'info');
  assert.equal(placed.at(-1).key, 'visit_source');
  assert.equal(placed.at(-1).order, Math.max(...placed.slice(0, -1).map(f => f.order)) + 1);
  const files = await s.admin.changedFiles('lead', id, ADMIN);
  assert.deepEqual(files.map(f => f.path), ['metadata/codes/lead_visit_source.json', 'metadata/objects/lead/fields.json', 'metadata/objects/lead/screens/create.json',
    'metadata/objects/lead/screens/detail.json', 'metadata/terms/en-US/lead.json', 'metadata/terms/ko-KR/lead.json']);
  await s.versions.publish(id, 'ad');
  const model = await modelOf(s.versions);
  assert.equal(buildUiModel(model, 'lead', 'en-US').fields.find(f => f.key === 'visit_source').label, 'Inflow source');
  assert.deepEqual(validateWrite(model, 'lead', { hospital_name: 'h', status: 'NEW', visit_source: 'WEB' }, 'create'), { ok: true, values: { hospital_name: 'h', status: 'NEW', visit_source: 'WEB' } });
  assert.deepEqual(validateWrite(model, 'lead', { visit_source: 'NOPE' }, 'update').errors, [{ code: 'BAD_ENUM', field: 'visit_source' }]);
});

test('add: refusals for keys, types, labels, options, places and lengths; nothing is staged', async () => {
  const { admin, versions, v1 } = await setup();
  const add = (field, more = {}) => ({ op: 'add', field, labels: L('k', 'e'), ...more });
  const got = await reasons(admin.stage('lead', { baseVersionId: v1, changes: [
    add({ key: 'x_mine', type: 'text' }), add({ key: 'Phone2', type: 'text' }), add({ key: 'phone', type: 'text' }),
    add({ key: 'target', type: 'reference' }), add({ key: 'note2', type: 'text' }, { labels: { 'ko-KR': 'k' } }),
    add({ key: 'kind', type: 'enum' }, { options: [] }), add({ key: 'kind2', type: 'enum' }, { options: [{ code: 'a', labels: L('k', 'e') }] }),
    add({ key: 'count', type: 'integer', maxLength: 5 }), add({ key: 'where', type: 'text' }, { place: [{ screen: 'detail', section: 'nope' }] }),
    add({ key: 'flag', type: 'boolean' }, { options: [{ code: 'A', labels: L('k', 'e') }] }),
  ] }, ADMIN));
  assert.deepEqual(got, ['KEY changes[#0]/field/key', 'KEY changes[#1]/field/key', 'KEY_TAKEN changes[#2]/field/key phone', 'TYPE changes[#3]/field/type',
    'LABEL changes[#4]/labels', 'OPTIONS_EMPTY changes[#5]/options', 'OPTION_CODE changes[#6]/options[#0] a', 'LENGTH changes[#7]/field/maxLength',
    'PLACE changes[#8]/place[#0]', 'NOT_ENUM changes[#9]/options']);
  assert.equal((await versions.published()).id, v1);
  assert.deepEqual(await reasons(admin.stage('lead', { baseVersionId: v1, changes: [SOURCE, SOURCE] }, ADMIN)), ['KEY_TAKEN changes[#1]/field/key visit_source']);
  assert.deepEqual(await reasons(admin.stage('lead', { baseVersionId: v1, changes: [] }, ADMIN)), ['SCHEMA /']);
});

test('hide: deprecated, out of screens and list views; values refused (FIELD_RETIRED) but clearing works; show again', async () => {
  const s = await setup();
  await stagePublish(s, [{ op: 'hide', key: 'keyman_school' }, { op: 'hide', key: 'main_system' }]);
  const model = await modelOf(s.versions), ob = model.object('lead');
  assert.ok(ob.object.fields.find(f => f.key === 'keyman_school').deprecated.since);
  assert.ok(ob.screens.every(e => !e.fields.fields.some(f => f.key === 'keyman_school' || f.key === 'main_system')));
  assert.deepEqual(validateWrite(model, 'lead', { keyman_school: 'S' }, 'update').errors, [{ code: 'FIELD_RETIRED', field: 'keyman_school' }]);
  assert.equal(validateWrite(model, 'lead', { keyman_school: null }, 'update').ok, true);
  const m = await s.admin.read('lead', ADMIN);
  assert.equal(m.fields.find(f => f.key === 'keyman_school').hidden, true);
  assert.deepEqual(await reasons(s.admin.stage('lead', { baseVersionId: m.publishedVersionId, changes: [{ op: 'length', key: 'keyman_school', maxLength: 300 }, { op: 'hide', key: 'main_system' }] }, ADMIN)),
    ['HIDDEN changes[#0] keyman_school', 'HIDDEN changes[#1] main_system']);
  await stagePublish(s, [{ op: 'show', key: 'keyman_school' }]);
  assert.equal((await modelOf(s.versions)).field('lead', 'keyman_school').deprecated, undefined);
});

test('hide: refused for required, system and used fields (with the places), and when not hidden for show', async () => {
  const { admin, v1 } = await setup();
  const got = await reasons(admin.stage('lead', { baseVersionId: v1, changes: [
    { op: 'hide', key: 'hospital_name' }, { op: 'hide', key: 'updated_at' }, { op: 'hide', key: 'owner_name' }, { op: 'show', key: 'phone' }, { op: 'hide', key: 'nope' },
  ] }, ADMIN));
  assert.equal(got[0], 'REQUIRED_HIDE changes[#0] hospital_name');
  assert.equal(got[1], 'SYSTEM changes[#1] updated_at');
  assert.ok(got.includes('IN_USE changes[#2] objects[lead]/access/rules[#0]/ownerField'));
  assert.ok(got.includes('NOT_HIDDEN changes[#3] phone'));
  assert.equal(got.at(-1), 'NOT_FOUND changes[#4]/key nope');
});

test('label, optional, length and options: what keeps stored values valid; the rest is refused', async () => {
  const s = await setup();
  await stagePublish(s, [SOURCE]);
  const base = (await s.versions.published()).id;
  const got = await reasons(s.admin.stage('lead', { baseVersionId: base, changes: [
    { op: 'optional', key: 'phone' }, { op: 'length', key: 'status_change_reason', maxLength: 100 }, { op: 'length', key: 'hira_sync_exclude_yn', maxLength: 10 },
    { op: 'options', key: 'status', options: [{ code: 'NEW', labels: L('k', 'e') }] }, { op: 'options', key: 'phone', options: [] },
    { op: 'options', key: 'visit_source', options: [{ code: 'WEB', labels: L('k', 'e') }] }, { op: 'label', key: 'sido', labels: L('', 'e') },
    { op: 'label', key: 'sido', labels: L('k', 'e') }, { op: 'label', key: 'sido', labels: L('k', 'e') },
  ] }, ADMIN));
  assert.deepEqual(got, ['NOT_REQUIRED changes[#0] phone', 'LENGTH changes[#1]/maxLength status_change_reason', 'LENGTH changes[#2]/maxLength hira_sync_exclude_yn',
    'OPTIONS_WORKFLOW changes[#3] status', 'NOT_ENUM changes[#4] phone', 'OPTION_REMOVED changes[#5]/options REFERRAL', 'LABEL changes[#6]/labels', 'TWICE changes[#7] sido', 'TWICE changes[#8] sido']);
  await stagePublish(s, [
    { op: 'label', key: 'sido', labels: L('sido ko', 'Province') }, { op: 'optional', key: 'hospital_name' }, { op: 'length', key: 'status_change_reason', maxLength: 800 },
    { op: 'options', key: 'visit_source', options: [{ code: 'WEB', labels: L('web ko', 'Website') }, { code: 'REFERRAL', labels: L('ref ko', 'Referral'), active: false }, { code: 'EXPO', labels: L('expo ko', 'Expo') }] },
  ]);
  const model = await modelOf(s.versions);
  assert.equal(model.term('lead.field.sido', 'en-US'), 'Province');
  assert.equal(model.field('lead', 'hospital_name').required, false);
  assert.ok(model.object('lead').screens.every(e => e.fields.fields.filter(f => f.key === 'hospital_name').every(f => !f.required)));
  assert.equal(model.field('lead', 'status_change_reason').maxLength, 800);
  assert.deepEqual(model.codeValues('lead_visit_source').map(c => [c.code, c.order, c.active]), [['WEB', 0, true], ['REFERRAL', 1, false], ['EXPO', 2, true]]);
  assert.equal(model.term('lead.visit_source.WEB', 'en-US'), 'Website');
});

test('stage: STALE_BASE after another publish; the comparison with the published version still applies', async () => {
  const s = await setup();
  await stagePublish(s, [{ op: 'label', key: 'sido', labels: L('a', 'b') }]);
  await rejects(s.admin.stage('lead', { changes: [{ op: 'hide', key: 'keyman_major' }], baseVersionId: s.v1 }, ADMIN), 'STALE_BASE');
  await rejects(s.admin.stage('lead', { changes: [SOURCE], baseVersionId: (await s.versions.published()).id }, { userId: 'x', permissions: [] }), 'FORBIDDEN');
});

test('check (F10-1): a format on text, a range on numbers, null clears; a new field can carry them; the rest is refused', async () => {
  const s = await setup();
  const base = (await s.versions.published()).id;
  const got = await reasons(s.admin.stage('lead', { baseVersionId: base, changes: [
    { op: 'check', key: 'open_date', format: 'email' }, { op: 'check', key: 'phone', format: 'fax' }, { op: 'check', key: 'sido', min: 1 },
    { op: 'add', field: { key: 'chairs', type: 'integer', min: 9, max: 1 }, labels: L('k', 'e') },
  ] }, ADMIN));
  assert.deepEqual(got, ['FORMAT changes[#0]/format', 'FORMAT changes[#1]/format', 'RANGE changes[#2]/min', 'RANGE changes[#3]/field/min']);
  await stagePublish(s, [{ op: 'check', key: 'phone', format: 'phone' }, { op: 'add', field: { key: 'chairs', type: 'integer', min: 0, max: 99 }, labels: L('k', 'Chairs') }]);
  let model = await modelOf(s.versions);
  assert.equal(model.field('lead', 'phone').format, 'phone');
  assert.deepEqual([model.field('lead', 'chairs').min, model.field('lead', 'chairs').max], [0, 99]);
  assert.deepEqual(validateWrite(model, 'lead', { hospital_name: 'H', status: 'NEW', phone: 'abc', chairs: 100 }, 'create').errors.map(e => e.code).sort(), ['BAD_FORMAT', 'OUT_OF_RANGE']);
  // A max below the stored min is refused; null clears.
  assert.deepEqual(await reasons(s.admin.stage('lead', { baseVersionId: (await s.versions.published()).id, changes: [{ op: 'check', key: 'chairs', max: -1 }] }, ADMIN)), ['RANGE changes[#0]/min']);
  await stagePublish(s, [{ op: 'check', key: 'phone', format: null }, { op: 'check', key: 'chairs', min: null, max: null }]);
  model = await modelOf(s.versions);
  assert.equal(model.field('lead', 'phone').format, undefined);
  assert.equal(model.field('lead', 'chairs').max, undefined);
});
