// Record names (F11-2): object.json `titleField` names a text field (R02 unknown, R12 not text); the screen model marks
// reference fields and inputs whose object names its records, so the screen offers a picker by name.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, buildUiModel, titleFieldOf, titleText } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const ACCOUNT = 'metadata/objects/account/object.json';
const load = title => loadRuntimeModel(editJson(readMetadata(), ACCOUNT, d => { if (title === undefined) delete d.titleField; else d.titleField = title; }));
const codes = loaded => loaded.issues.filter(i => i.severity === 'error').map(i => `${i.code}:${i.path}`);

test('titleField: a text field of the object; unknown is R02, another type is R12', () => {
  assert.deepEqual(codes(load('name')), []);
  assert.deepEqual(codes(load('nope')), ['R02_UNKNOWN_FIELD:objects[account]/object/titleField']);
  assert.deepEqual(codes(load('parent_account')), ['R12_TITLE_FIELD_TYPE:objects[account]/object/titleField']);
});

test('the repository names lead, account, contact, opportunity and activity records', () => {
  const { model } = loadRuntimeModel(readMetadata());
  assert.deepEqual(['lead', 'account', 'contact', 'opportunity', 'activity'].map(o => titleFieldOf(model, o)), ['hospital_name', 'name', 'surname', 'name', 'subject']);
  assert.deepEqual([titleText('  Seoul  '), titleText(''), titleText(null), titleText('x'.repeat(300)).length], ['Seoul', null, null, 200]);
});

test('reference fields and inputs to a named object are marked lookup; without a title field they are not', () => {
  const named = buildUiModel(loadRuntimeModel(readMetadata()).model, 'lead', 'en-US');
  assert.equal(named.fields.find(f => f.key === 'converted_account').lookup, true);
  assert.equal(named.actions.find(a => a.key === 'convert').inputs.find(i => i.key === 'existing_account').lookup, true);
  const plain = buildUiModel(load(undefined).model, 'lead', 'en-US');
  assert.equal(plain.fields.find(f => f.key === 'converted_account').lookup, undefined);
  assert.equal(plain.actions.find(a => a.key === 'convert').inputs.find(i => i.key === 'existing_account').lookup, undefined);
  assert.equal(plain.actions.find(a => a.key === 'convert').inputs.find(i => i.key === 'existing_contact').lookup, true);
});
