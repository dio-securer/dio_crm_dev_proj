// Screen chunk files (F10-5): a screen too large for one file is screens/<screen>/01.json, 02.json, ... joined on read; the
// writer splits only when needed; the screen editor and the field editor write a chunked screen back as chunks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldAdmin, MetadataVersions, ScreenAdmin, loadRuntimeModel, memoryVersionStore } = require('../dist');
const { screenEntryFiles, fitsLimits } = require('@dio-crm/contracts/metadata');
const { readMetadata, readJson } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const DETAIL = 'metadata/objects/lead/screens/detail.json';
const CREATE = 'metadata/objects/lead/screens/create.json';
// F10-6: the lead detail screen is itself kept in chunks now; `detail()` is the joined screen.
const detail = () => readJson(readMetadata(), DETAIL);
const isDetail = p => p === DETAIL || p.startsWith('metadata/objects/lead/screens/detail/');
/** The lead detail screen with a new tab of 10 sections (the lead's own screen already passes the file limits). */
function big() {
  const e = detail();
  e.screen.tabs.push({ id: 'more', labelKey: e.screen.tabs[0].labelKey, order: 9 });
  for (let i = 0; i < 10; i++) e.screen.sections.push({ id: `more${i}`, tabId: 'more', titleKey: e.screen.sections[0].titleKey, order: 10 + i, columns: 2 });
  return e;
}
const chunked = () => { const files = screenEntryFiles('lead', big()); return [...readMetadata().filter(f => !isDetail(f.path)), ...files]; };

test('the writer keeps a screen that fits as one file and splits a large one into chunks within the limits', () => {
  assert.deepEqual(screenEntryFiles('lead', readJson(readMetadata(), CREATE)).map(f => f.path), [CREATE]);
  const files = screenEntryFiles('lead', big());
  assert.ok(files.length >= 2);
  assert.deepEqual(files.map(f => f.path), files.map((_, i) => `metadata/objects/lead/screens/detail/0${i + 1}.json`));
  assert.ok(files.every(f => fitsLimits(f.content)));
});

test('read: the chunks join into the same screen; a gap or a chunk folder next to the file is refused', () => {
  const { model, issues } = loadRuntimeModel(chunked());
  assert.deepEqual(issues.filter(i => i.severity === 'error'), []);
  const got = model.object('lead').screens.find(s => s.screen.screenKey === 'detail');
  assert.deepEqual(JSON.parse(JSON.stringify(got)), big());
  const gap = chunked().map(f => (f.path.endsWith('detail/02.json') ? { ...f, path: f.path.replace('02.json', '07.json') } : f));
  assert.ok(loadRuntimeModel(gap).issues.some(i => i.code === 'F02_MISPLACED_FILE'));
  assert.ok(loadRuntimeModel([...chunked(), { path: DETAIL, content: JSON.stringify(detail()) }]).issues.some(i => i.code === 'F02_MISPLACED_FILE'));
});

async function setup(files) {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(files, 'seed');
  await versions.publish(v1, 'seed');
  return { versions, v1 };
}

test('the screen editor opens a chunked screen and stages it back as chunks', async () => {
  const { versions, v1 } = await setup(chunked());
  const screens = new ScreenAdmin(versions);
  assert.ok((await screens.index(ADMIN)).objects.find(o => o.object === 'lead').screens.includes('detail'));
  const s = structuredClone((await screens.read('lead', 'detail', ADMIN)).entry);
  s.fields.fields.find(f => f.key === 'phone').order = 7;
  const v = await versions.version(await screens.stage('lead', 'detail', { screen: s, baseVersionId: v1 }, ADMIN));
  assert.ok(!v.files.some(f => f.path === DETAIL));
  assert.ok(v.files.filter(f => f.path.startsWith('metadata/objects/lead/screens/detail/')).length >= 2);
  const again = loadRuntimeModel(v.files).model.object('lead').screens.find(x => x.screen.screenKey === 'detail');
  assert.equal(again.fields.fields.find(f => f.key === 'phone').order, 7);
});

test('the field editor places a new field on a chunked screen and leaves the other screens as they were', async () => {
  const { versions, v1 } = await setup(chunked());
  const L = { 'ko-KR': 'k', 'en-US': 'e' };
  const { id } = await new FieldAdmin(versions).stage('lead', { changes: [{ op: 'add', field: { key: 'chairs', type: 'integer' }, labels: L, place: [{ screen: 'detail', section: 'info' }] }], baseVersionId: v1 }, ADMIN);
  const v = await versions.version(id);
  const before = await versions.version(v1);
  assert.equal(v.files.find(f => f.path === CREATE).content, before.files.find(f => f.path === CREATE).content);
  const s = loadRuntimeModel(v.files).model.object('lead').screens.find(x => x.screen.screenKey === 'detail');
  assert.ok(s.fields.fields.some(f => f.key === 'chairs' && f.sectionId === 'info'));
  assert.ok(!v.files.some(f => f.path === DETAIL));
});
