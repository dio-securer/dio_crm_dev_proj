// F12-1: the engine menu (metadata/menu.json): object or address, mobile slots, cycles, depth, companies.
const { test } = require('node:test');
const { m, variant, expectIssue, expectClean, assert } = require('./helpers.cjs');

const node = (id, extra) => ({ id, parentId: null, labelKey: 'menu.leads', order: 0, ...extra });

test('a node with an engine object, a mobile slot and companies is clean', () => {
  expectClean(variant(b => { b.menu.nodes.push(node('lead_obj', { object: 'lead', mobile: 1, companyCodes: ['DIO', 'TEST1'], icon: 'lead' })); }));
});

test('R01 an object that is not an engine object', () => {
  expectIssue(variant(b => { b.menu.nodes.push(node('x', { object: 'nothing' })); }), 'R01_UNKNOWN_ENTITY', 'menu/nodes[x]/object');
});

test('R13_MENU_TARGET an object and an address together', () => {
  expectIssue(variant(b => { b.menu.nodes.push(node('x', { object: 'lead', route: '/leads' })); }), 'R13_MENU_TARGET', 'menu/nodes[x]');
});

test('R13_MENU_MOBILE_SLOT two nodes in one slot; slots stay within 1..5 by the schema', () => {
  expectIssue(variant(b => { b.menu.nodes.push(node('a', { route: '/a', mobile: 2 }), node('b', { route: '/b', mobile: 2 })); }), 'R13_MENU_MOBILE_SLOT', 'menu/nodes[b]/mobile');
  const six = variant(b => { b.menu.nodes.push(node('a', { route: '/a', mobile: 6 })); });
  assert.ok(m.validateBundle(six).some(i => i.code === 'M01_SCHEMA_INVALID'));
});

test('R13_MENU_CYCLE and R13_MENU_DEPTH', () => {
  expectIssue(variant(b => { b.menu.nodes.push(node('a', { parentId: 'b' }), node('b', { parentId: 'a' })); }), 'R13_MENU_CYCLE', 'menu/nodes[a]/parentId');
  expectIssue(variant(b => { b.menu.nodes.push(node('d1', { parentId: 'leads' }), node('d2', { parentId: 'd1' })); }), 'R13_MENU_DEPTH', 'menu/nodes[d2]/parentId');
});

test('feature and permission are optional; an engine action key of a permission set is a known permission', () => {
  expectClean(variant(b => { b.menu.nodes.push(node('g', {})); }));
  expectIssue(variant(b => { b.menu.nodes.push(node('g', { permission: 'no.such' })); }), 'R07_UNKNOWN_PERMISSION', 'menu/nodes[g]/permission');
});

test('an icon outside the shell icons is refused by the schema', () => {
  assert.ok(m.validateBundle(variant(b => { b.menu.nodes.push(node('g', { icon: 'rocket' })); })).some(i => i.code === 'M01_SCHEMA_INVALID'));
});

test('menuForCompany: absent or empty companies mean every company', () => {
  assert.equal(m.menuForCompany({}, 'PT'), true);
  assert.equal(m.menuForCompany({ companyCodes: [] }, 'PT'), true);
  assert.equal(m.menuForCompany({ companyCodes: ['DIO'] }, 'PT'), false);
  assert.equal(m.menuForCompany({ companyCodes: ['DIO', 'PT'] }, 'PT'), true);
  assert.equal(m.menuForCompany({ companyCodes: ['DIO'] }, undefined), false);
  assert.equal(m.menuForCompany({}, undefined), true);
});

test('every icon a menu may name is one the app shell draws (frontend/src/ui/AppShell.tsx iconPaths)', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../frontend/src/ui/AppShell.tsx'), 'utf8');
  const block = text.slice(text.indexOf('const iconPaths'), text.indexOf('};', text.indexOf('const iconPaths')));
  const drawn = new Set([...block.matchAll(/^\s+([a-z0-9]+):/gm)].map(x => x[1]));
  assert.deepEqual(m.MENU_ICONS.filter(i => !drawn.has(i)), []);
});

test('F13-1: features may be limited to companies by code; a feature not named is off; bad codes refused', () => {
  const features = { items: [{ key: 'erp_integration', enabled: true, companyCodes: ['DIO'] }, { key: 'lead_workflow', enabled: true }, { key: 'off', enabled: false }] };
  assert.equal(m.featureOnFor(features, 'erp_integration', 'DIO'), true);
  assert.equal(m.featureOnFor(features, 'erp_integration', 'PT'), false);
  assert.equal(m.featureOnFor(features, 'erp_integration', undefined), false);
  assert.equal(m.featureOnFor(features, 'lead_workflow', 'PT'), true);
  assert.equal(m.featureOnFor(features, 'off', 'DIO'), false);
  assert.equal(m.featureOnFor(features, 'missing', 'DIO'), false);
  assert.equal(m.engineFeaturesSchema.safeParse({ items: [{ key: 'x', enabled: true, companyCodes: ['bad code'] }] }).success, false);
  assert.equal(m.engineMenuSchema.safeParse({ nodes: [{ id: 'a', parentId: null, labelKey: 'k', companyIds: [1] }] }).success, false);
});
