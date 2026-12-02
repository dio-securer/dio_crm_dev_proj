// The screen editor's server side (F6-1): read, stage only placement changes (load checks first), new sections with titles
// in both languages, refusals with their reasons, the base version (STALE_BASE) and the changed files of a version.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MetadataVersions, ScreenAdmin, ScreenEditError, WorkflowAdmin, memoryVersionStore, VersionError } = require('../dist');
const { readMetadata, editJson, readJson } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const EDITOR = { userId: 'ed', permissions: ['config.edit'] };
const DETAIL = 'metadata/objects/lead/screens/detail.json';
// F10-6: the lead detail screen is kept in chunks (screens/detail/NN.json); the editor's files are those chunks.
const isDetail = p => p === DETAIL || /^metadata\/objects\/lead\/screens\/detail\/\d{2}\.json$/.test(p);
const KO = 'metadata/terms/ko-KR/lead.json', EN = 'metadata/terms/en-US/lead.json';
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, screens: new ScreenAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof ScreenEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}`); } assert.fail('not refused'); };
const clone = x => structuredClone(x);
const field = (entry, key) => entry.fields.fields.find(f => f.key === key);

test('read: the published screen, the screen list, the UI model, the base id; admins only; unknown is 404', async () => {
  const { screens, v1 } = await setup();
  const m = await screens.read('lead', 'detail', ADMIN);
  assert.deepEqual(m.entry, readJson(readMetadata(), DETAIL));
  assert.deepEqual(m.screens.sort(), ['create', 'detail']);
  assert.equal(m.publishedVersionId, v1);
  assert.equal(m.canPublish, true);
  assert.equal((await screens.read('lead', 'detail', EDITOR)).canPublish, false);
  assert.ok(m.ui.fields.some(f => f.key === 'hospital_name'));
  assert.equal((await screens.read('lead', 'detail', ADMIN, 'en-US')).ui.locale, 'en-US');
  await rejects(screens.read('lead', 'detail', { userId: 'u', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
  await rejects(screens.read('lead', 'nope', ADMIN), 'NOT_FOUND');
  await rejects(screens.read('nope', 'detail', ADMIN), 'NOT_FOUND');
  await rejects(screens.read('lead', '../x', ADMIN), 'NOT_FOUND');
});

test('stage: moving a field, hiding one, columns and order change only the screen file; the version names its base', async () => {
  const { versions, screens, v1 } = await setup();
  const s = clone((await screens.read('lead', 'detail', ADMIN)).entry);
  field(s, 'phone').sectionId = 'region'; field(s, 'phone').order = 3;
  field(s, 'business_no').visible = false;
  s.screen.sections.find(x => x.id === 'region').columns = 1;
  s.screen.tabs.reverse().forEach((t, i) => { t.order = i; });
  const id = await screens.stage('lead', 'detail', { screen: s, baseVersionId: v1, note: 'move phone' }, EDITOR);
  const v = await versions.version(id);
  assert.equal(v.baseId, v1);
  assert.equal(v.note, 'move phone');
  const before = readMetadata();
  const changed = v.files.filter(f => before.find(b => b.path === f.path)?.content !== f.content).map(f => f.path);
  assert.ok(changed.length > 0 && changed.every(isDetail), changed.join());
  assert.equal(field(readJson(v.files, DETAIL), 'phone').sectionId, 'region');
  assert.deepEqual((await screens.changedFiles('lead', 'detail', id, EDITOR)).map(f => f.path), changed.sort());
});

test('stage refuses what the editor may not change, with every reason; nothing is staged', async () => {
  const { versions, screens, v1 } = await setup();
  const s = clone((await screens.read('lead', 'detail', ADMIN)).entry);
  field(s, 'updated_at').readOnly = false;
  field(s, 'phone').required = true;
  field(s, 'sido').labelKey = 'lead.field.sigungu';
  s.fields.fields = s.fields.fields.filter(f => f.key !== 'address');
  s.fields.fields.push({ ...field(s, 'sido'), key: 'extra' });
  s.screen.sections.find(x => x.id === 'info').titleKey = 'lead.section.region';
  s.screen.screenKey = 'create';
  const r = await reasons(screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN));
  for (const want of ['FIELD_LOCKED fields/fields[updated_at]', 'FIELD_LOCKED fields/fields[phone]', 'FIELD_LOCKED fields/fields[sido]', 'FIELD_REMOVED fields/fields[address]',
    'FIELD_ADDED fields/fields[extra]', 'LABEL_CHANGED screen/sections[info]/titleKey', 'SCREEN_IDENTITY screen/screenKey']) assert.ok(r.includes(want), `${want} in ${r}`);
  assert.ok((await reasons(screens.stage('lead', 'detail', { screen: { screen: 1 }, baseVersionId: v1 }, ADMIN)))[0].startsWith('SCHEMA'));
  const ext = clone((await screens.read('lead', 'detail', ADMIN)).entry);
  ext.fields.extensionDefinitions = [{ key: 'x_a', type: 'text', labelKey: 'lead.field.phone', nullable: true, active: true, searchable: false }];
  assert.deepEqual(await reasons(screens.stage('lead', 'detail', { screen: ext, baseVersionId: v1 }, ADMIN)), ['EXTENSIONS_CHANGED fields/extensionDefinitions']);
  assert.equal((await versions.published()).id, v1);
  assert.equal((await versions.version(v1 + 1)), undefined);
});

test('stage runs the load checks: a field moved to a removed section, a required field hidden on create are 422', async () => {
  const { screens, v1 } = await setup();
  const s = clone((await screens.read('lead', 'detail', ADMIN)).entry);
  s.screen.sections = s.screen.sections.filter(x => x.id !== 'region');
  await assert.rejects(screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'R03_UNKNOWN_SECTION'));
  const c = clone((await screens.read('lead', 'create', ADMIN)).entry);
  field(c, 'hospital_name').visible = false;
  await assert.rejects(screens.stage('lead', 'create', { screen: c, baseVersionId: v1 }, ADMIN), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'R10_REQUIRED_HIDDEN'));
});

test('new sections and tabs: id and title key fixed, titles in both languages, never over an existing text', async () => {
  const { versions, screens, v1 } = await setup();
  const base = (await screens.read('lead', 'detail', ADMIN)).entry;
  const s = clone(base);
  s.screen.tabs.push({ id: 'more', labelKey: 'lead.tab.more', order: 2 });
  s.screen.sections.push({ id: 'contact_2', tabId: 'more', titleKey: 'lead.section.contact_2', order: 0, columns: 2 });
  field(s, 'phone').sectionId = 'contact_2'; field(s, 'phone').order = 0;
  const labels = [{ key: 'lead.tab.more', 'ko-KR': ' More (ko) ', 'en-US': 'More' }, { key: 'lead.section.contact_2', 'ko-KR': 'Contact (ko)', 'en-US': 'Contact' }];
  assert.deepEqual(await reasons(screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN)),
    ['NEW_LABEL_MISSING screen/tabs[more]/labelKey', 'NEW_LABEL_MISSING screen/sections[contact_2]/titleKey']);
  assert.deepEqual(await reasons(screens.stage('lead', 'detail', { screen: s, baseVersionId: v1, newLabels: [labels[0], { ...labels[1], 'en-US': ' ' }, { key: 'lead.x', 'ko-KR': 'a', 'en-US': 'b' }] }, ADMIN)),
    ['NEW_LABEL_TEXT newLabels[lead.section.contact_2]/en-US', 'NEW_LABEL_UNUSED newLabels[lead.x]']);
  const id = await screens.stage('lead', 'detail', { screen: s, baseVersionId: v1, newLabels: labels }, ADMIN);
  const files = await screens.changedFiles('lead', 'detail', id, ADMIN);
  assert.ok(isDetail(files[0].path));
  assert.deepEqual(files.map(f => f.path).filter(p => !isDetail(p)), [KO, EN]);
  assert.equal(JSON.parse(files.find(f => f.path === KO).content)['lead.tab.more'], 'More (ko)');
  assert.ok(files.every(f => f.content.endsWith('}\n')));
  await versions.publish(id, 'ad');
  const ui = (await screens.read('lead', 'detail', ADMIN, 'en-US')).ui.screens.find(x => x.key === 'detail');
  assert.equal(ui.sections.find(x => x.id === 'contact_2').title, 'Contact');
  // Wrong key, wrong id, and a title key that already has a text.
  const w = clone(base);
  w.screen.sections.push({ id: 'Bad-Id', tabId: 'basic', titleKey: 'lead.section.Bad-Id', order: 9, columns: 1 }, { id: 'ok', tabId: 'basic', titleKey: 'lead.section.info', order: 9, columns: 1 },
    { id: 'region_2', tabId: 'basic', titleKey: 'lead.section.region_2', order: 9, columns: 1 });
  const p = (await versions.published()).id;
  const terms = editJson((await versions.published()).files, 'metadata/terms/ko-KR/lead.json', d => { d['lead.section.region_2'] = 'taken'; });
  await versions.publish(await versions.stage(terms, 'seed'), 'seed');
  const now = (await versions.published()).id;
  assert.notEqual(p, now);
  assert.deepEqual(await reasons(screens.stage('lead', 'detail', { screen: w, baseVersionId: now, newLabels: [{ key: 'lead.section.region_2', 'ko-KR': 'a', 'en-US': 'b' }] }, ADMIN)),
    ['NEW_ID screen/sections[Bad-Id]/titleKey', 'NEW_LABEL_KEY screen/sections[ok]/titleKey', 'NEW_LABEL_EXISTS screen/sections[region_2]/titleKey']);
});

test('base version: staging on an old read is 409; publishing an editor version after another publish is 409; old versions still publish', async () => {
  const { versions, screens, v1 } = await setup();
  const s = clone((await screens.read('lead', 'detail', ADMIN)).entry);
  field(s, 'phone').visible = false;
  const edit = await screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN);
  const other = await versions.stage(readMetadata(), 'seed');
  await versions.publish(other, 'seed');
  await rejects(screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN), 'STALE_BASE');
  await rejects(versions.publish(edit, 'ad'), 'STALE_BASE');
  assert.equal((await versions.version(edit)).status, 'staging');
  const again = await screens.stage('lead', 'detail', { screen: s, baseVersionId: other }, ADMIN);
  assert.equal((await versions.publish(again, 'ad')).id, again);
  // The workflow editor names its base too.
  const wf = new WorkflowAdmin(versions);
  const model = await wf.read('lead', ADMIN);
  assert.equal(model.publishedVersionId, again);
  const staged = await wf.stage('lead', model.workflow, ADMIN, undefined, again);
  assert.equal((await versions.version(staged)).baseId, again);
  await rejects(wf.stage('lead', model.workflow, ADMIN, undefined, v1), 'STALE_BASE');
});

test('changed files: admins only, unknown version 404, a version without a base returns every editor file', async () => {
  const { screens, v1 } = await setup();
  await rejects(screens.changedFiles('lead', 'detail', v1, { userId: 'u', permissions: [] }), 'FORBIDDEN');
  await rejects(screens.changedFiles('lead', 'detail', 999, ADMIN), 'NOT_FOUND');
  const all = (await screens.changedFiles('lead', 'detail', v1, ADMIN)).map(f => f.path);
  assert.deepEqual(all, [...readMetadata().map(f => f.path).filter(isDetail).sort(), KO, EN]);
});

test('index: every object with its screens and whether it has a workflow; admins only', async () => {
  const { screens } = await setup();
  const idx = await screens.index(ADMIN, 'en-US');
  const lead = idx.objects.find(o => o.object === 'lead');
  assert.deepEqual(lead.screens.sort(), ['create', 'detail']);
  assert.equal(lead.workflow, true);
  assert.equal(lead.label, 'Lead');
  assert.equal(idx.objects.find(o => o.object === 'account').workflow, false);
  await rejects(screens.index({ userId: 'u', permissions: [] }), 'FORBIDDEN');
});
