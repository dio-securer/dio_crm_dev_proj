// F13-3: fields used by some companies only (companyCodes). The field editor sets and changes the list (a new field is
// used by the editor's company), the screen model of another company leaves the field out, and a required field is not
// required for a company that does not use it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldAdmin, FieldEditError, MetadataVersions, buildUiModel, loadRuntimeModel, memoryVersionStore, uiForCompany, unusedFields, validateWrite } = require('../dist');
const { readMetadata, readJson } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'], companyCode: 'PT' };
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
const NIF = { op: 'add', field: { key: 'tax_number', type: 'text' }, labels: L('tax ko', 'Tax number'), place: [{ screen: 'create', section: 'info' }] };
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new FieldAdmin(versions), v1 };
}
const fieldIn = (files, key) => readJson(files, 'metadata/objects/lead/fields/02.json').fields.find(f => f.key === key)
  ?? readJson(files, 'metadata/objects/lead/fields/01.json').fields.find(f => f.key === key);
const publish = async (s, changes, actor = ADMIN) => {
  const { id } = await s.admin.stage('lead', { changes, baseVersionId: (await s.versions.published()).id }, actor);
  await s.versions.publish(id, 'ad');
  return loadRuntimeModel((await s.versions.published()).files).model;
};

test('a new field is used by the editor\'s company only; companyCodes given wins; empty means every company', async () => {
  const s = await setup();
  let model = await publish(s, [NIF]);
  assert.deepEqual(model.field('lead', 'tax_number').companyCodes, ['PT']);
  model = await publish(s, [{ ...NIF, field: { key: 'tax_office', type: 'text', companyCodes: ['TR', 'PT', 'TR'] } }]);
  assert.deepEqual(model.field('lead', 'tax_office').companyCodes, ['PT', 'TR']);
  model = await publish(s, [{ ...NIF, field: { key: 'tax_all', type: 'text', companyCodes: [] } }]);
  assert.equal(model.field('lead', 'tax_all').companyCodes, undefined);
  // Without the editor's company (add-field from the repository): every company.
  model = await publish(s, [{ ...NIF, field: { key: 'tax_repo', type: 'text' } }], { ...ADMIN, companyCode: undefined });
  assert.equal(model.field('lead', 'tax_repo').companyCodes, undefined);
  const read = await s.admin.read('lead', ADMIN);
  assert.deepEqual(read.fields.find(f => f.key === 'tax_office').companyCodes, ['PT', 'TR']);
  assert.equal(read.companyCode, 'PT');
  assert.ok(['DIO', 'PT', 'TR'].every(c => read.companyCodes.includes(c)), read.companyCodes.join(','));
});

test('companies: change the list of an existing field, clear it; bad codes are refused', async () => {
  const s = await setup();
  let model = await publish(s, [{ op: 'companies', key: 'interest_product', companyCodes: ['DIO'] }]);
  assert.deepEqual(model.field('lead', 'interest_product').companyCodes, ['DIO']);
  model = await publish(s, [{ op: 'companies', key: 'interest_product', companyCodes: [] }]);
  assert.equal(model.field('lead', 'interest_product').companyCodes, undefined);
  for (const bad of [['a b'], 'DIO', [1]]) {
    await assert.rejects(s.admin.stage('lead', { changes: [{ op: 'companies', key: 'interest_product', companyCodes: bad }], baseVersionId: (await s.versions.published()).id }, ADMIN),
      e => e instanceof FieldEditError && e.refusals.some(r => r.reason === 'COMPANIES'));
  }
  await assert.rejects(s.admin.stage('lead', { changes: [{ op: 'companies', key: 'updated_at', companyCodes: ['DIO'] }], baseVersionId: (await s.versions.published()).id }, ADMIN),
    e => e instanceof FieldEditError && e.refusals.some(r => r.reason === 'SYSTEM'));
});

test('screen model: another company does not see an unused field; the companies that use it do', async () => {
  const s = await setup();
  const model = await publish(s, [{ op: 'companies', key: 'interest_product', companyCodes: ['DIO'] }]);
  const ui = buildUiModel(model, 'lead', 'en-US');
  const has = u => [u.fields.some(f => f.key === 'interest_product'), u.screens.some(x => x.fields.some(f => f.key === 'interest_product'))];
  assert.deepEqual(has(ui), [true, true]);
  assert.deepEqual(has(uiForCompany(ui, model, 'DIO')), [true, true]);
  assert.deepEqual(has(uiForCompany(ui, model, 'PT')), [false, false]);
  assert.deepEqual(has(uiForCompany(ui, model, undefined)), [false, false]);
  assert.ok(unusedFields(model, 'lead', 'PT').has('interest_product'));
  assert.equal(unusedFields(model, 'lead', 'DIO').size, 0);
  assert.equal(uiForCompany(ui, model, 'DIO').fields.length, ui.fields.length);
});

test('required: a company that does not use a required field may create without it; the others may not', async () => {
  const s = await setup();
  const model = await publish(s, [{ op: 'companies', key: 'hospital_name', companyCodes: ['DIO'] }]);
  const body = { status: 'NEW' };
  const code = (c) => { const r = validateWrite(model, 'lead', body, 'create', undefined, c); return r.ok ? 'ok' : r.errors.map(e => `${e.code} ${e.field}`).join(','); };
  assert.match(code({ code: 'DIO' }), /REQUIRED hospital_name/);
  assert.doesNotMatch(code({ code: 'PT' }), /hospital_name/);
  assert.match(code(undefined), /REQUIRED hospital_name/);
});
