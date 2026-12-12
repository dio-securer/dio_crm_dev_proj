// F12-3, F12-4: the menu editor: nodes with names in both locales, staging set/add changes (names to the dictionary, order,
// off, companies, bottom bar), every refusal, the load checks (two nodes in one slot), STALE_BASE, admins only, changed
// files, and "see as this role".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldEditError, MenuAdmin, MetadataVersions, VersionError, buildMenu, loadRuntimeModel, memoryVersionStore } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const EDITOR = { userId: 'ed', permissions: ['config.edit'] };
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new MenuAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof FieldEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}`); } assert.fail('not refused'); };
const modelOf = async (versions, id) => loadRuntimeModel((await versions.version(id)).files).model;

test('index: nodes with both names, engine objects, roles and icons; editors only', async () => {
  const { admin, v1 } = await setup();
  const idx = await admin.index(EDITOR);
  const lead = idx.nodes.find(n => n.id === 'lead');
  assert.equal(lead.object, 'lead');
  assert.equal(lead.labels['en-US'], 'Leads');
  assert.ok(lead.labels['ko-KR'].length > 0);
  assert.deepEqual(idx.objects.map(o => o.key), ['account', 'activity', 'contact', 'contract', 'lead', 'opportunity', 'order', 'order_item', 'payment_schedule', 'product', 'return_item', 'return_request', 'sales_material', 'sales_target']);
  assert.ok(idx.roles.includes('SALES_REP'));
  assert.equal(idx.mobileSlots, 5);
  assert.equal(idx.publishedVersionId, v1);
  assert.equal(idx.canPublish, false);
  await rejects(admin.index({ userId: 'x', permissions: [] }), 'FORBIDDEN');
});

test('stage: rename, reorder, turn off, companies, bottom bar swap and a new group with an object under it', async () => {
  const { admin, versions, v1 } = await setup();
  const id = (await admin.stage({ baseVersionId: v1, note: 'menu', changes: [
    { op: 'set', id: 'contact', labels: L('KO customer contacts', 'Customer contacts'), order: 5, companyCodes: ['TEST2', 'TEST1', 'TEST2'] },
    { op: 'set', id: 'ops', active: false },
    { op: 'set', id: 'order', mobile: null },
    { op: 'set', id: 'contact', mobile: 5 },
  ] }, EDITOR).catch(e => e)).id;
  assert.equal(id, undefined, 'one node twice in one list is refused');
  const staged = (await admin.stage({ baseVersionId: v1, changes: [
    { op: 'set', id: 'contact', labels: L('KO customer contacts', 'Customer contacts'), order: 5, companyCodes: ['TEST2', 'TEST1', 'TEST2'], mobile: 5 },
    { op: 'set', id: 'ops', active: false },
    { op: 'set', id: 'order', mobile: null },
    { op: 'add', id: 'field_work', parentId: null, labels: L('KO field work', 'Field work'), order: 15 },
    { op: 'add', id: 'field_activity', parentId: 'field_work', object: 'activity', icon: 'activity', labels: L('KO field activities', 'Field activities') },
  ] }, EDITOR)).id;
  const m = await modelOf(versions, staged);
  const node = k => m.bundle.menu.nodes.find(n => n.id === k);
  assert.deepEqual(node('contact').companyCodes, ['TEST1', 'TEST2']);
  assert.equal(node('contact').mobile, 5);
  assert.equal(node('order').mobile, undefined);
  assert.equal(node('ops').active, false);
  assert.equal(m.term('menu.contact', 'en-US'), 'Customer contacts');
  assert.equal(m.term('menu.field_activity', 'en-US'), 'Field activities');
  const built = buildMenu(m, { companyCode: 'TEST1' }, 'en-US');
  assert.deepEqual(built.tree.map(i => i.id), ['home', 'sales', 'field_work', 'deals', 'insight', 'inbox']);
  assert.equal(built.mobile.at(-1).id, 'contact');
  const files = await admin.changedFiles(staged, EDITOR);
  assert.deepEqual(files.map(f => f.path), ['metadata/menu.json', 'metadata/terms/en-US/menu.json', 'metadata/terms/ko-KR/menu.json']);
});

test('refusals, load checks and a stale base', async () => {
  const { admin, versions, v1 } = await setup();
  assert.deepEqual(await reasons(admin.stage({ baseVersionId: v1, changes: [
    { op: 'set', id: 'nothing' },
    { op: 'set', id: 'lead', mobile: 6 },
    { op: 'set', id: 'account', icon: 'rocket' },
    { op: 'add', id: 'opportunity', parentId: null, labels: L('a', 'b') },
    { op: 'add', id: 'Bad-Id', parentId: null, labels: L('a', 'b') },
    { op: 'add', id: 'x1', parentId: null, labels: L('', 'b') },
    { op: 'add', id: 'x2', parentId: null, labels: L('a', 'b'), object: 'nothing' },
    { op: 'add', id: 'x3', parentId: null, labels: L('a', 'b'), object: 'lead', route: '/x' },
    { op: 'set', id: 'contact', companyCodes: ['x!'] },
    { op: 'remove', id: 'pipeline' },
  ] }, EDITOR)), ['NOT_FOUND [#0]/id', 'PLACE [#1]/mobile', 'TYPE [#2]/icon', 'KEY_TAKEN [#3]/id', 'KEY [#4]/id', 'LABEL [#5]/labels', 'NOT_FOUND [#6]/object', 'TYPE [#7]', 'RANGE [#8]/companyCodes', 'SCHEMA [#9]']);
  // Two nodes in one bottom bar slot pass the change checks but not the load checks (R13).
  await assert.rejects(admin.stage({ baseVersionId: v1, changes: [{ op: 'set', id: 'contact', mobile: 1 }] }, EDITOR), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'R13_MENU_MOBILE_SLOT'));
  await assert.rejects(admin.stage({ baseVersionId: v1, changes: [{ op: 'set', id: 'sales', parentId: 'lead' }] }, EDITOR), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'R13_MENU_CYCLE'));
  const v2 = (await admin.stage({ baseVersionId: v1, changes: [{ op: 'set', id: 'ops', active: false }] }, EDITOR)).id;
  await versions.publish(v2, 'ad');
  await rejects(admin.stage({ baseVersionId: v1, changes: [{ op: 'set', id: 'ops', active: true }] }, EDITOR), 'STALE_BASE');
});

test('see as this role: the menu and object access of one role in one company; editors only; bad queries refused', async () => {
  const { admin } = await setup();
  const p = await admin.preview({ role: 'SALES_REP', companyCode: 'TEST1', locale: 'ko-KR' }, EDITOR);
  assert.equal(p.objects.find(o => o.object === 'lead').create, true);
  assert.ok(p.menu.tree.length > 0);
  await rejects(admin.preview({ role: 'sales rep', companyCode: 'TEST1', locale: 'ko-KR' }, EDITOR), 'BAD_REQUEST');
  await rejects(admin.preview({ role: 'SALES_REP', companyCode: 'x!', locale: 'ko-KR' }, EDITOR), 'BAD_REQUEST');
  await rejects(admin.preview({ role: 'SALES_REP', companyCode: 'TEST1', locale: 'fr' }, EDITOR), 'BAD_REQUEST');
  await rejects(admin.preview({ role: 'SALES_REP', companyCode: 'TEST1', locale: 'ko-KR' }, { userId: 'x', permissions: [] }), 'FORBIDDEN');
});
