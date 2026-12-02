// Input formats and number ranges (F10-1): the pure format check, the write check with format and range, and the metamodel
// options (format on text only, min/max on numbers only, min <= max).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, validateWrite, normalizeFormat, inRange } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const FIELDS = 'metadata/objects/lead/fields.json';
const extra = (key, type, more = {}) => ({ aliases: [], key, labelKey: 'lead.field.phone', required: false, system: false, type, ...more });
function load(add) { return loadRuntimeModel(editJson(readMetadata(), FIELDS, d => { d.fields.push(...add); })); }

test('formats: what passes and how it is stored', () => {
  assert.equal(normalizeFormat('email', ' a.b@dio.co.kr '), 'a.b@dio.co.kr');
  for (const bad of ['abc', 'a@b', 'a @b.com', '@b.com']) assert.equal(normalizeFormat('email', bad), undefined, bad);
  assert.equal(normalizeFormat('phone', '01012345678'), '010-1234-5678');
  assert.equal(normalizeFormat('phone', '02 123 4567'), '02-123-4567');
  assert.equal(normalizeFormat('phone', '(031)123-4567'), '031-123-4567');
  assert.equal(normalizeFormat('phone', '1588-1234'), '1588-1234');
  assert.equal(normalizeFormat('phone', '+82 10 1234 5678'), '+821012345678');
  for (const bad of ['abcd', '12345', '010-1234-56789-1']) assert.equal(normalizeFormat('phone', bad), undefined, bad);
  assert.equal(normalizeFormat('url', 'dio.co.kr'), 'https://dio.co.kr');
  assert.equal(normalizeFormat('url', 'http://dio.co.kr/a'), 'http://dio.co.kr/a');
  for (const bad of ['not a url', 'ftp://dio.co.kr', 'localhost']) assert.equal(normalizeFormat('url', bad), undefined, bad);
  assert.equal(normalizeFormat('bizno', '1208147521'), '120-81-47521');
  assert.equal(normalizeFormat('bizno', '120-81-47521'), '120-81-47521');
  for (const bad of ['12', '1208147522', '120814752a']) assert.equal(normalizeFormat('bizno', bad), undefined, bad);
  assert.equal(normalizeFormat('zip', '06236'), '06236');
  assert.equal(normalizeFormat('zip', '0623'), undefined);
  assert.equal(inRange({ min: 0, max: 100 }, 100), true);
  assert.equal(inRange({ min: 0, max: 100 }, 100.5), false);
  assert.equal(inRange({}, -5), true);
});

test('the write check applies the format and the range, and stores the normalised text', () => {
  const loaded = load([extra('mail', 'text', { format: 'email' }), extra('biz', 'text', { format: 'bizno' }), extra('ratio', 'decimal', { min: 0, max: 100 }), extra('chairs', 'integer', { min: 0 })]);
  assert.deepEqual(loaded.issues.filter(i => i.severity === 'error'), []);
  const m = loaded.model, base = { hospital_name: 'H1', status: 'NEW' };
  const ok = validateWrite(m, 'lead', { ...base, mail: 'x@dio.com', biz: '1208147521', ratio: 100, chairs: 0 }, 'create');
  assert.equal(ok.ok, true);
  assert.equal(ok.values.biz, '120-81-47521');
  const bad = validateWrite(m, 'lead', { ...base, mail: 'abc', biz: '12', ratio: 150, chairs: -1 }, 'create');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors.map(e => `${e.code}:${e.field}`).sort(), ['BAD_FORMAT:biz', 'BAD_FORMAT:mail', 'OUT_OF_RANGE:chairs', 'OUT_OF_RANGE:ratio']);
  // An empty value is not checked against the format (only required is).
  assert.equal(validateWrite(m, 'lead', { ...base, mail: '' }, 'create').ok, true);
});

test('metamodel: format on text only, range on numbers only, min not above max', () => {
  const codes = add => load(add).issues.filter(i => i.severity === 'error').map(i => i.code).sort();
  assert.deepEqual(codes([extra('d', 'date', { format: 'email' })]), ['R10_OPTION_NOT_ALLOWED']);
  assert.deepEqual(codes([extra('t', 'text', { min: 1 })]), ['R10_OPTION_NOT_ALLOWED']);
  assert.deepEqual(codes([extra('n', 'integer', { min: 5, max: 1 })]), ['R10_RANGE_ORDER']);
  assert.deepEqual(codes([extra('n', 'integer', { min: 1, max: 5 })]), []);
});
