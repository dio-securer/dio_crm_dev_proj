// F14-1: the metadata set of a new engine object (docs/framework/design/F14-definition.md, "새 개체 명령").
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyNewObject, buildUiModel, loadRuntimeModel } = require('../dist');
const { diffBundles } = require('@dio-crm/contracts/metadata');
const { readMetadata } = require('./metadata-files.cjs');

const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
const base = () => { const files = readMetadata(); return { files, bundle: loadRuntimeModel(files).model.bundle }; };
const errorsOf = files => loadRuntimeModel(files).issues.filter(i => i.severity === 'error');

test('a new object loads with name, owner, parent, screens, view, access, terms, menu and files', () => {
  const { files, bundle } = base();
  const out = applyNewObject(files, bundle, { key: 'visit_plan', labels: L('Visit plan (ko)', 'Visit plan'), parent: 'account', menu: { parentId: 'sales' }, files: true });
  assert.deepEqual(out.refusals, []);
  assert.deepEqual(errorsOf(out.files), []);
  const model = loadRuntimeModel(out.files).model;
  const ob = model.object('visit_plan');
  assert.equal(ob.object.titleField, 'name');
  assert.deepEqual(ob.object.files, { enabled: true });
  const f = k => ob.object.fields.find(x => x.key === k);
  assert.deepEqual([f('name').type, f('name').required, f('name').maxLength], ['text', true, 200]);
  assert.equal(f('owner_name').format, 'user');
  assert.deepEqual([f('account').type, f('account').referenceObject, f('account').required], ['reference', 'account', true]);
  assert.deepEqual(ob.screens.map(s => s.screen.screenKey).sort(), ['create', 'detail']);
  assert.ok(ob.screens.every(s => s.screen.sections.some(x => x.id === 'info')));
  assert.deepEqual(ob.listViews.views.map(v => v.key), ['all']);
  assert.deepEqual(ob.access.rules.map(r => [r.kind, r.ownerField]), [['own', 'owner_name'], ['members', 'owner_name'], ['subtree', 'owner_name']]);
  assert.ok(out.files.some(x => x.path === 'metadata/terms/en-US/visit_plan.json'));
  assert.ok(model.bundle.menu.nodes.some(n => n.id === 'visit_plan' && n.object === 'visit_plan' && n.parentId === 'sales'));
  assert.ok(buildUiModel(model, 'account', 'ko-KR').related.some(r => r.object === 'visit_plan'));
  assert.equal(buildUiModel(model, 'visit_plan', 'en-US').object.label, 'Visit plan');
});

test('without parent, menu, grants or files only the object folder and its terms are written', () => {
  const { files, bundle } = base();
  const out = applyNewObject(files, bundle, { key: 'goal', labels: L('Goal (ko)', 'Goal') });
  assert.deepEqual(out.refusals, []);
  const before = new Map(files.map(f => [f.path, f.content]));
  const changed = out.files.filter(f => before.get(f.path) !== f.content).map(f => f.path);
  assert.ok(changed.every(p => p.startsWith('metadata/objects/goal/') || /^metadata\/terms\/[a-z]{2}-[A-Z]{2}\/goal\.json$/.test(p)), changed.join(','));
  assert.equal(loadRuntimeModel(out.files).model.object('goal').object.files, undefined);
});

test('refused, with no file changed: taken, aliased, reserved, unknown parent, menu, set, icon, empty label, bad name', () => {
  const { files, bundle } = base();
  const alias = bundle.objects.flatMap(o => o.object.aliases)[0];
  const cases = [
    [{ key: 'lead', labels: L('a', 'a') }, 'KEY_TAKEN'],
    ...(alias ? [[{ key: alias, labels: L('a', 'a') }, 'KEY_TAKEN']] : []),
    ...['engine', 'menu', 'code', 'region'].map(key => [{ key, labels: L('a', 'a') }, 'RESERVED']),
    [{ key: 'x_one', labels: L('a', 'a'), parent: 'nope' }, 'NOT_FOUND'],
    [{ key: 'x_one', labels: L('a', 'a'), menu: { parentId: 'nope' } }, 'NOT_FOUND'],
    [{ key: 'x_one', labels: L('a', 'a'), menu: { parentId: 'sales', icon: 'nope' } }, 'NOT_FOUND'],
    [{ key: 'x_one', labels: L('a', 'a'), grants: [{ set: 'nope', level: 'all' }] }, 'NOT_FOUND'],
    [{ key: 'x_one', labels: L('', 'a') }, 'LABEL'],
    [{ key: 'Bad-Name', labels: L('a', 'a') }, 'SCHEMA'],
  ];
  for (const [input, reason] of cases) {
    const out = applyNewObject(files, bundle, input);
    assert.ok(out.refusals.some(r => r.reason === reason), `${JSON.stringify(input)} -> ${JSON.stringify(out.refusals)}`);
    assert.deepEqual(out.files, files);
  }
});

test('a read grant opens the object read-only for the set, and the comparison reports the roles widened (D08)', () => {
  const { files, bundle } = base();
  const out = applyNewObject(files, bundle, { key: 'goal', labels: L('Goal (ko)', 'Goal'), grants: [{ set: 'lead_sales', level: 'read' }] });
  assert.deepEqual(out.refusals, []);
  const after = loadRuntimeModel(out.files).model.bundle;
  const set = after.permissionSets.find(s => s.key === 'lead_sales');
  assert.deepEqual(set.objects.goal, { create: false, delete: false, edit: false, read: true });
  assert.deepEqual(set.fields.goal, { '*': { edit: false, read: true } });
  const widened = diffBundles(bundle, after).filter(i => i.code === 'D08_GRANT_WIDENED');
  assert.ok(widened.some(i => i.data.role === 'SALES_REP'), JSON.stringify(widened));
});
