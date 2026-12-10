// F15-1: permission sets too large for one file are security/permission-sets/01.json, 02.json, … joined in order.
const { test } = require('node:test');
const { m, variant, assert } = require('./helpers.cjs');
const objects = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`obj_${i}`, { read: true, create: true, edit: true, delete: true }]));
const set = key => ({ key, name: key, objects });
const bundle = m.metadataBundleSchema.parse(variant(b => Object.assign(b, { permissionSets: [set('s1'), set('s2'), set('s3')] })));
const issues = files => m.bundleFromFiles(files).issues.map(i => `${i.code} ${i.path}`);

test('large sets are written in chunks of whole sets and read back the same', () => {
  const files = m.filesFromBundle(bundle);
  const paths = files.map(f => f.path).filter(p => p.includes('permission-sets'));
  assert.deepEqual(paths, ['metadata/security/permission-sets/01.json', 'metadata/security/permission-sets/02.json', 'metadata/security/permission-sets/03.json']);
  const back = m.bundleFromFiles(files);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(back.bundle.permissionSets, bundle.permissionSets);
});

test('a single file next to chunks, or a gap in the numbers, is a misplaced file', () => {
  const files = m.filesFromBundle(bundle);
  const one = { path: 'metadata/security/permission-sets.json', content: JSON.stringify({ items: [] }) };
  assert.ok(issues([...files, one]).includes('F02_MISPLACED_FILE metadata/security/permission-sets.json'));
  const gap = files.filter(f => f.path !== 'metadata/security/permission-sets/02.json');
  assert.ok(issues(gap).includes('F02_MISPLACED_FILE metadata/security/permission-sets'));
});
