// Linked choices (F10-2): the region code groups load from their chunk files, the metamodel checks the parent links, the
// write check refuses a child that is not under the value above it, and the screen model carries the links.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, parentMismatches, buildUiModel } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const FIELDS = 'metadata/objects/lead/fields.json';
const extra = (key, group, more = {}) => ({ aliases: [], key, labelKey: 'lead.field.phone', required: false, system: false, type: 'enum', enumCodeGroup: group, ...more });
const linked = [extra('r_sido', 'region_sido'), extra('r_sgg', 'region_sigungu', { dependsOn: 'r_sido' })];
const load = (add, files = readMetadata()) => loadRuntimeModel(editJson(files, FIELDS, d => { d.fields.push(...add); }));
const errors = loaded => loaded.issues.filter(i => i.severity === 'error').map(i => `${i.code}:${i.path}`);

test('the region groups load from codes/region_sigungu/NN.json, every district under its province', () => {
  const { model, issues } = load(linked);
  assert.deepEqual(issues.filter(i => i.severity === 'error'), []);
  const sido = model.codeValues('region_sido'), sgg = model.codeValues('region_sigungu');
  assert.equal(sido.length, 17);
  assert.ok(sgg.length > 200);
  assert.equal(sgg.find(v => v.code === '41111').parent, '41');
  assert.ok(sgg.every(v => sido.some(s => s.code === v.parent)));
});

test('metamodel: C10_PARENT for a bad parent link, a loop, and a dependsOn that does not match the groups', () => {
  const sgg = f => f.path.startsWith('metadata/codes/region_sigungu/01.json');
  const files = readMetadata();
  const edit = (pred, fn) => files.map(f => (pred(f) ? { ...f, content: JSON.stringify(fn(JSON.parse(f.content))) } : f));
  assert.match(errors(load(linked, edit(sgg, g => { g.values[0].parent = '99'; return g; })))[0], /^C10_PARENT:codes\/groups\[region_sigungu\]\/values/);
  assert.match(errors(load(linked, edit(sgg, g => { delete g.values[0].parent; return g; })))[0], /^C10_PARENT:/);
  const loop = edit(f => f.path === 'metadata/codes/region_sido.json', g => ({ ...g, parentGroup: 'region_sigungu', values: g.values.map(v => ({ ...v, parent: '11110' })) }));
  assert.ok(errors(load(linked, loop)).some(e => e.startsWith('C10_PARENT:codes/groups[region_sido]/parentGroup')));
  assert.deepEqual(errors(load([extra('r_sido', 'region_sido'), extra('r_sgg', 'region_sigungu', { dependsOn: 'hospital_name' })])).map(e => e.split(':')[0]), ['C10_PARENT']);
  assert.deepEqual(errors(load([extra('a', 'region_sido', { dependsOn: 'status' })])).map(e => e.split(':')[0]), ['C10_PARENT']);
  assert.deepEqual(errors(load([{ ...extra('t', undefined, { dependsOn: 'status' }), type: 'text', enumCodeGroup: undefined }])).map(e => e.split(':')[0]), ['R10_OPTION_NOT_ALLOWED']);
});

test('chunk files: numbers without a gap, never next to codes/<group>.json', () => {
  const files = readMetadata();
  const gap = files.map(f => (f.path === 'metadata/codes/region_sigungu/02.json' ? { ...f, path: 'metadata/codes/region_sigungu/09.json' } : f));
  assert.ok(load(linked, gap).issues.some(i => i.code === 'F02_MISPLACED_FILE'));
  const twice = [...files, { path: 'metadata/codes/region_sigungu.json', content: JSON.stringify({ key: 'region_sigungu', values: [] }) }];
  assert.ok(load(linked, twice).issues.some(i => i.code === 'F02_MISPLACED_FILE'));
});

test('a district must sit under the province above it, checked only when either changes', () => {
  const { model } = load(linked);
  assert.deepEqual(parentMismatches(model, 'lead', { r_sido: '41', r_sgg: '41111' }, ['r_sido', 'r_sgg']), []);
  assert.deepEqual(parentMismatches(model, 'lead', { r_sido: '11', r_sgg: '41111' }, ['r_sgg']), [{ code: 'PARENT_MISMATCH', field: 'r_sgg' }]);
  assert.deepEqual(parentMismatches(model, 'lead', { r_sido: null, r_sgg: '41111' }, ['r_sido']), [{ code: 'PARENT_MISMATCH', field: 'r_sgg' }]);
  assert.deepEqual(parentMismatches(model, 'lead', { r_sido: '11', r_sgg: null }, ['r_sido']), []);
  // A stored pair from before the link is left alone while neither field changes.
  assert.deepEqual(parentMismatches(model, 'lead', { r_sido: '11', r_sgg: '41111' }, ['hospital_name']), []);
});

test('the screen model carries dependsOn and each option\'s parent', () => {
  const { model } = load(linked);
  const ui = buildUiModel(model, 'lead', 'ko-KR');
  const f = ui.fields.find(x => x.key === 'r_sgg');
  assert.equal(f.dependsOn, 'r_sido');
  const option = f.options.find(o => o.code === '41111');
  assert.equal(option.parent, '41');
  assert.ok(option.label.length > 0 && option.label !== 'region.sigungu.41111');
});
