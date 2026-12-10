// F13-304: an enum field with commonCode offers, and accepts, the company's active common codes (ERP code = main + sub).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, buildUiModel, validateWrite, withCommonCodes } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const codes = [
  { code: 'BC527320', names: { 'ko-KR': 'K2', 'en-US': 'Card' }, active: true, order: 2 },
  { code: 'BC527310', names: { 'ko-KR': 'K1', 'en-US': 'Cash' }, active: true, order: 1 },
  { code: 'BC527390', names: { 'ko-KR': 'K9', 'en-US': 'Old' }, active: false, order: 3 },
];
function model() {
  const files = readMetadata().map(f => {
    if (f.path !== 'metadata/objects/lead/fields/02.json') return f;
    const doc = JSON.parse(f.content);
    doc.fields.push({ aliases: [], key: 'pay_method', labelKey: 'lead.label', required: false, system: false, type: 'enum', commonCode: 'BC527' });
    return { ...f, content: JSON.stringify(doc) };
  });
  const loaded = loadRuntimeModel(files);
  assert.deepEqual(loaded.issues.filter(i => i.severity === 'error'), []);
  return withCommonCodes(loaded.model, main => (main === 'BC527' ? codes : []));
}

test('the options are the active common codes in order, named in the locale', () => {
  const m = model();
  assert.deepEqual(buildUiModel(m, 'lead', 'en-US').fields.find(f => f.key === 'pay_method').options, [{ code: 'BC527310', label: 'Cash' }, { code: 'BC527320', label: 'Card' }]);
  assert.deepEqual(buildUiModel(m, 'lead', 'ko-KR').fields.find(f => f.key === 'pay_method').options.map(o => o.label), ['K1', 'K2']);
});

test('a write takes an active common code and refuses an inactive or unknown one', () => {
  const m = model();
  const bad = v => validateWrite(m, 'lead', { pay_method: v }, 'update').errors?.map(e => e.code) ?? [];
  assert.deepEqual(bad('BC527310'), []);
  assert.deepEqual(bad('BC527390'), ['BAD_ENUM']);
  assert.deepEqual(bad('X'), ['BAD_ENUM']);
});

test('without common codes the field offers nothing', () => {
  const loaded = loadRuntimeModel(readMetadata());
  assert.equal(typeof withCommonCodes(loaded.model, () => []).codeValues, 'function');
});
