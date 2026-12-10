// F16-1/2: the contract, payment schedule, order, order item and product objects of metadata/, and the actions that are
// switched per company (features.json companyCodes / exceptCompanyCodes): ERP registration for the ERP company (01),
// in-CRM approval for every other company.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { actionFeatureOn, buildUiModel, loadRuntimeModel, uiForCompany } = require('../dist');
const { featureOnFor } = require('@dio-crm/contracts/metadata');
const { readMetadata } = require('./metadata-files.cjs');

const model = () => {
  const loaded = loadRuntimeModel(readMetadata());
  assert.deepEqual(loaded.issues.filter(i => i.severity === 'error'), []);
  return loaded.model;
};
const actionKeys = (m, object, code) => uiForCompany(buildUiModel(m, object, 'ko-KR'), m, code).actions.map(a => a.key).sort();

test('the five objects are in the published model with their parents', () => {
  const m = model();
  for (const o of ['contract', 'payment_schedule', 'order', 'order_item', 'product']) assert.ok(m.object(o), o);
  assert.equal(m.field('payment_schedule', 'contract').referenceObject, 'contract');
  assert.equal(m.field('order', 'contract').referenceObject, 'contract');
  assert.equal(m.field('order_item', 'order').referenceObject, 'order');
  assert.equal(m.field('order_item', 'product').referenceObject, 'product');
  const ui = buildUiModel(m, 'contract', 'ko-KR');
  assert.deepEqual(ui.related.map(r => r.object).sort(), ['order', 'payment_schedule', 'return_request']);
  assert.deepEqual(ui.stages.states, ['DRAFT', 'REQUESTED', 'APPROVED', 'REJECTED']);
});

test('contract amount and discount rate are calculated', () => {
  const { formulaValues } = require('../dist');
  const m = model();
  const v = formulaValues(m.object('contract').object.fields, { product_amount: 1000000, goods_amount: 200000, surcharge_rate: 25 });
  assert.equal(v.amount, 1200000);
  assert.equal(v.discount_rate, 20);
  const line = formulaValues(m.object('order_item').object.fields, { quantity: 3, unit_price: 1500 });
  assert.equal(line.amount, 4500);
});

test('exceptCompanyCodes: on for every company but the ones named; unknown company keeps it on', () => {
  const features = { items: [{ key: 'a', enabled: true, exceptCompanyCodes: ['01'] }, { key: 'b', enabled: true, companyCodes: ['01'] }] };
  assert.equal(featureOnFor(features, 'a', '01'), false);
  assert.equal(featureOnFor(features, 'a', '49'), true);
  assert.equal(featureOnFor(features, 'a', undefined), true);
  assert.equal(featureOnFor(features, 'b', '01'), true);
  assert.equal(featureOnFor(features, 'b', '49'), false);
});

test('ERP company gets ERP registration, other companies get in-CRM approval', () => {
  const m = model();
  assert.deepEqual(actionKeys(m, 'contract', '01'), ['erp_approve', 'erp_reject', 'place_order', 'request_erp']);
  assert.deepEqual(actionKeys(m, 'contract', '49'), ['place_order', 'request_approval']);
  assert.deepEqual(actionKeys(m, 'opportunity', '49'), ['create_contract']);
  const def = key => m.object('contract').actions.actions.find(a => a.key === key);
  assert.equal(actionFeatureOn(m, def('request_erp'), '49'), false);
  assert.equal(actionFeatureOn(m, def('request_approval'), '01'), false);
  // Without a company (older tokens) every switched-on action stays, as before F16.
  assert.equal(actionFeatureOn(m, def('request_erp')), true);
});
