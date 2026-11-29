// The identity of a widening (wideningOf, wideningKey, parseWidenings): what a publish is told to accept is exactly
// what the guard's P6 declaration names.
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const { m, assert } = require('./helpers.cjs');

const repo = path.resolve(__dirname, '../..');
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel); else files.push({ path: rel, content: fs.readFileSync(path.join(repo, rel), 'utf8') });
  }
})('metadata');
const head = m.bundleFromFiles(files).bundle;
const edit = fn => { const b = structuredClone(head); fn(b); return b; };
const lead = b => b.objects.find(o => o.object.key === 'lead');
const base = edit(b => { b.orgCharts = []; lead(b).access.rules = lead(b).access.rules.filter(r => r.kind !== 'subtree'); });
const widenings = (from, to) => m.diffBundles(from, to).map(i => m.wideningOf(i, to));

test('each widening issue has one identity: the file and the exact value', () => {
  const list = widenings(base, head);
  assert.equal(list.length, 8);
  assert.deepEqual(list[0], { file: 'metadata/objects/lead/access.json', to: { kind: 'subtree', ownerField: 'owner_name' } });
  const dom = list.find(w => w.to.user === 'v-dom-head');
  assert.deepEqual(Object.keys(dom.to).sort(), ['companyId', 'gained', 'kind', 'user']);
  assert.equal(dom.file, 'metadata/security/org/virtual_domestic_sales.json');
  assert.equal(dom.to.companyId, '-1');
  assert.equal(new Set(list.map(m.wideningKey)).size, 8);
  assert.deepEqual(m.parseWidenings(JSON.parse(JSON.stringify(list))), list);
});

test('a role allowed more is a widening of profiles.json', () => {
  const more = edit(b => { b.profiles[0].roles.push('ANYONE'); });
  const [w] = widenings(head, more);
  assert.equal(w.file, 'metadata/security/profiles.json');
  assert.equal(w.to.kind, 'grant-widened');
  assert.equal(w.to.role, 'ANYONE');
  assert.ok(w.to.gained.length > 0);
});

test('what is not a widening has no identity', () => {
  const removed = edit(b => { lead(b).object.fields = lead(b).object.fields.filter(f => f.key !== 'keyman_major'); });
  const issues = m.diffBundles(head, removed);
  assert.ok(issues.length > 0);
  for (const i of issues) assert.equal(m.wideningOf(i, removed), null);
  // A widening issue without usable structured values cannot be named, so it cannot be acknowledged or declared.
  const d07 = m.diffBundles(base, head).find(i => i.code === 'D07_ORG_WIDENED');
  for (const data of [undefined, {}, { ...d07.data, gained: [] }, { ...d07.data, gained: ['a(b'] }, { ...d07.data, user: 'zz(evil' }, { ...d07.data, companyId: '7' }, { ...d07.data, chart: '../x' }]) {
    assert.equal(m.wideningOf({ ...d07, data }, head), null);
  }
  assert.equal(m.wideningOf({ ...d07, severity: 'warning' }, head), null);
  assert.equal(m.wideningOf({ code: 'D05_ACCESS_WIDENED', severity: 'error', path: 'objects[lead]/access/rules[#99]', message: '' }, head), null);
});

test('the key ignores key order and nothing else', () => {
  const a = { file: 'metadata/objects/lead/access.json', to: { kind: 'own', ownerField: 'owner_name' } };
  const b = { to: { ownerField: 'owner_name', kind: 'own' }, file: 'metadata/objects/lead/access.json' };
  assert.equal(m.wideningKey(a), m.wideningKey(b));
  for (const c of [{ ...a, to: { ...a.to, permission: 'lead.read' } }, { ...a, to: { kind: 'own', ownerField: 'owner_name ' } }, { ...a, file: 'metadata/objects/leads/access.json' }]) {
    assert.notEqual(m.wideningKey(a), m.wideningKey(c));
  }
});

test('parseWidenings takes only { file, to } with text values and a known file', () => {
  const ok = { file: 'metadata/security/profiles.json', to: { kind: 'grant-widened', role: '*', gained: 'lead:read' } };
  assert.deepEqual(m.parseWidenings([]), []);
  assert.deepEqual(m.parseWidenings([ok]), [ok]);
  const bad = [undefined, null, 'x', {}, [null], [[]], [{ file: ok.file }], [{ ...ok, rule: 'P6' }], [{ ...ok, file: 'metadata/menu.json' }], [{ ...ok, file: `${ok.file}/../x` }],
    [{ ...ok, to: [] }], [{ ...ok, to: {} }], [{ ...ok, to: { kind: 1 } }], [{ ...ok, to: { kind: '' } }], [{ ...ok, to: { kind: { a: 1 } } }], [{ ...ok, to: { 'a b': 'x' } }]];
  for (const raw of bad) assert.equal(m.parseWidenings(raw), null, JSON.stringify(raw));
});
