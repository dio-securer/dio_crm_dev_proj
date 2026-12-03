// F12-6: the dictionary editor: prefixes with counts, one prefix or a search, keys missing a language, staging changed texts
// of existing keys (both languages, into the prefix's file), refusals, admins only, STALE_BASE and changed files.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldEditError, MetadataVersions, TermAdmin, VersionError, loadRuntimeModel, memoryVersionStore } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const EDITOR = { userId: 'ed', permissions: ['config.edit'] };
async function setup(files = readMetadata()) {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(files, 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new TermAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);

test('prefixes, one prefix, a search; editors only; a query without prefix or text is refused', async () => {
  const { admin } = await setup();
  const idx = await admin.index(EDITOR);
  for (const p of ['lead', 'account', 'engine', 'menu', 'code']) assert.ok(idx.prefixes.some(x => x.prefix === p && x.count > 0), p);
  const menu = await admin.list({ prefix: 'menu' }, EDITOR);
  assert.equal(menu.entries.find(e => e.key === 'menu.lead').texts['en-US'], 'Leads');
  assert.deepEqual(menu.entries.find(e => e.key === 'menu.lead').missing, []);
  const found = await admin.list({ q: 'LEADS' }, EDITOR);
  assert.ok(found.entries.some(e => e.key === 'menu.lead'));
  await rejects(admin.list({}, EDITOR), 'BAD_REQUEST');
  await rejects(admin.list({ prefix: '../x' }, EDITOR), 'BAD_REQUEST');
  await rejects(admin.index({ userId: 'x', permissions: [] }), 'FORBIDDEN');
});

test('stage: changed texts land in the prefix files of each language; the published model reads them', async () => {
  const { admin, versions, v1 } = await setup();
  const id = (await admin.stage({ baseVersionId: v1, changes: [{ key: 'menu.lead', texts: { 'en-US': 'Prospects' } }, { key: 'engine.action.back', texts: { 'en-US': 'Back to the record list', 'ko-KR': 'KO back' } }] }, EDITOR)).id;
  const m = loadRuntimeModel((await versions.version(id)).files).model;
  assert.equal(m.term('menu.lead', 'en-US'), 'Prospects');
  assert.equal(m.term('engine.action.back', 'ko-KR'), 'KO back');
  assert.deepEqual((await admin.changedFiles(id, EDITOR)).map(f => f.path), ['metadata/terms/en-US/engine.json', 'metadata/terms/en-US/menu.json', 'metadata/terms/ko-KR/engine.json']);
});

test('refusals: an unknown key, twice, an empty or unknown language, a wrong shape; and a stale base', async () => {
  const { admin, versions, v1 } = await setup();
  await assert.rejects(admin.stage({ baseVersionId: v1, changes: [
    { key: 'nothing.here', texts: { 'en-US': 'x' } },
    { key: 'menu.lead', texts: { 'en-US': '  ' } },
    { key: 'menu.lead', texts: { 'en-US': 'y' } },
    { key: 'menu.account', texts: { 'fr-FR': 'z' } },
    { key: 'menu.contact', text: 'z' },
  ] }, EDITOR), e => e instanceof FieldEditError && JSON.stringify(e.refusals.map(r => `${r.reason} ${r.path}`)) === JSON.stringify(['NOT_FOUND [#0]/key', 'LABEL [#1]/texts/en-US', 'TWICE [#2]/key', 'SCHEMA [#3]/texts/fr-FR', 'SCHEMA [#4]']));
  const v2 = (await admin.stage({ baseVersionId: v1, changes: [{ key: 'menu.lead', texts: { 'en-US': 'Prospects' } }] }, EDITOR)).id;
  await versions.publish(v2, 'ad');
  await rejects(admin.stage({ baseVersionId: v1, changes: [{ key: 'menu.lead', texts: { 'en-US': 'Leads' } }] }, EDITOR), 'STALE_BASE');
});

test('a key missing a language is listed with what is missing (missing=true keeps only those)', async () => {
  const files = readMetadata().map(f => (f.path === 'metadata/terms/en-US/menu.json' ? { ...f, content: JSON.stringify({ ...JSON.parse(f.content), 'menu.orphan': 'Only English' }) } : f));
  const loaded = loadRuntimeModel(files);
  // An unused key with one language passes the load checks (R04 checks the labels the settings use).
  assert.ok(loaded.model, JSON.stringify(loaded.issues.slice(0, 3)));
  const { admin } = await setup(files);
  const page = await admin.list({ prefix: 'menu', missing: 'true' }, EDITOR);
  assert.deepEqual(page.entries.map(e => [e.key, e.missing]), [['menu.orphan', ['ko-KR']]]);
});
