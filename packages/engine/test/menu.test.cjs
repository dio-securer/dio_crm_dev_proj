// F12-2, F12-4: the menu a person sees (company, feature, permission, object read), the bottom bar, the company switch of an
// object, and "see as this role".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildMenu, loadRuntimeModel, menuPreview, objectOffForCompany, profileRoles } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const load = files => { const r = loadRuntimeModel(files); assert.ok(r.model, JSON.stringify(r.issues.filter(i => i.severity === 'error')).slice(0, 400)); return r.model; };
const model = load(readMetadata());
const withMenu = edit => load(editJson(readMetadata(), 'metadata/menu.json', doc => edit(doc.nodes)));
const set = (key, objects) => ({ key, objects });
const ids = items => items.map(i => i.id);
const flat = items => items.flatMap(i => [i.id, ...flat(i.children)]);

test('every published item for someone the profiles do not narrow; groups hold their items; labels per locale', () => {
  const m = buildMenu(model, { companyCode: 'TEST1' }, 'ko-KR');
  assert.deepEqual(ids(m.tree), ['home', 'sales', 'deals', 'insight', 'inbox']);
  assert.equal(m.tree[0].to, '/engine/home');
  assert.deepEqual(ids(m.tree[1].children).slice(0, 5), ['lead', 'account', 'contact', 'activity', 'opportunity']);
  assert.equal(m.tree[1].children[0].label, model.term('menu.lead', 'ko-KR'));
  assert.equal(m.tree[1].children[0].to, '/engine/lead');
  assert.equal(buildMenu(model, { companyCode: 'TEST1' }, 'en-US').tree[1].children[0].label, 'Leads');
  assert.deepEqual(ids(m.mobile), ['lead', 'account', 'activity', 'opportunity', 'order']);
  assert.ok(!ids(m.more).includes('lead') && ids(m.more).includes('contact'));
});

test('object read access decides an object item; a group without visible items is dropped; the bar pulls up', () => {
  const grants = { sets: [set('s', { lead: { read: true }, activity: { read: true } })] };
  const onlyObjects = withMenu(nodes => nodes.forEach(n => { if (n.route) n.active = false; }));
  const m = buildMenu(onlyObjects, { companyCode: 'TEST1', grants }, 'ko-KR');
  assert.deepEqual(flat(m.tree), ['sales', 'lead', 'activity']);
  assert.deepEqual(ids(m.mobile), ['lead', 'activity']);
  const restricted = buildMenu(onlyObjects, { companyCode: 'TEST1', grants: { ...grants, restrictions: [set('r', { lead: { read: true } })] } }, 'ko-KR');
  assert.deepEqual(flat(restricted.tree), ['sales', 'activity']);
});

test('companies: a node for other companies is hidden, and the object is off for a company every naming node leaves out', () => {
  const m2 = withMenu(nodes => { nodes.find(n => n.id === 'contact').companyCodes = ['TEST2']; });
  assert.ok(!flat(buildMenu(m2, { companyCode: 'TEST1' }, 'ko-KR').tree).includes('contact'));
  assert.ok(flat(buildMenu(m2, { companyCode: 'TEST2' }, 'ko-KR').tree).includes('contact'));
  assert.equal(objectOffForCompany(m2, 'contact', 'TEST1'), true);
  assert.equal(objectOffForCompany(m2, 'contact', 'TEST2'), false);
  assert.equal(objectOffForCompany(m2, 'lead', 'TEST1'), false);
  // A caller whose company is not known (a token from before F13) sees only what every company sees.
  assert.ok(!flat(buildMenu(m2, {}, 'ko-KR').tree).includes('contact'));
  assert.equal(objectOffForCompany(m2, 'contact', undefined), true);
  // A node turned off hides the item for everybody but does not close the object (hiding is not access control).
  const off = withMenu(nodes => { nodes.find(n => n.id === 'lead').active = false; });
  assert.ok(!flat(buildMenu(off, { companyCode: 'TEST1' }, 'ko-KR').tree).includes('lead'));
  assert.equal(objectOffForCompany(off, 'lead', 'TEST1'), false);
});

test('feature and permission of a node: token permissions or engine action grants', () => {
  const m = withMenu(nodes => { nodes.find(n => n.id === 'ops').permission = 'config.edit'; nodes.find(n => n.id === 'pipeline').featureKey = 'lead_workflow'; });
  const grants = { sets: [set('s', {})] };
  assert.ok(!flat(buildMenu(m, { companyCode: 'TEST1', grants }, 'ko-KR').tree).includes('ops'));
  assert.ok(flat(buildMenu(m, { companyCode: 'TEST1', grants, permissions: ['config.edit'] }, 'ko-KR').tree).includes('ops'));
  assert.ok(flat(buildMenu(m, { companyCode: 'TEST1' }, 'ko-KR').tree).includes('pipeline'));
});

test('settings without a menu give no menu (the shell keeps its own)', () => {
  const none = load(readMetadata().filter(f => f.path !== 'metadata/menu.json' && !f.path.endsWith('/menu.json')));
  assert.equal(buildMenu(none, { companyCode: 'TEST1' }, 'ko-KR'), undefined);
});

test('see as a role: the profiles roles, the menu and the object access of that role alone', () => {
  assert.deepEqual(profileRoles(model), ['BRANCH_MANAGER', 'CRM_ADMIN', 'HQ_MANAGER', 'SALES_REP']);
  const p = menuPreview(model, 'SALES_REP', -1, 'ko-KR');
  assert.equal(p.objects.find(o => o.object === 'lead').read, true);
  assert.ok(flat(p.menu.tree).includes('lead'));
  const nobody = menuPreview(model, 'NO_SUCH_ROLE', -1, 'ko-KR');
  assert.ok(nobody.objects.every(o => !o.read));
  assert.ok(!flat(nobody.menu.tree).includes('lead'));
  assert.ok(flat(nobody.menu.tree).includes('fulfillment'), 'an older screen is not narrowed by engine object access');
  // F16: contract became an engine object, so a role without contract access no longer sees it.
  assert.ok(!flat(nobody.menu.tree).includes('contract'));
});
