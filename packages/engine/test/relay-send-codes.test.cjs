// F13b-6: CRM choice codes -> ERP codes for the send step.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { erpCodeOf, SEND_CODE_MAPS } = require('../dist');

test('the choices matched by name map to their ERP codes', () => {
  assert.equal(erpCodeOf('order_delivery_type', 'V03'), 'BC9123');
  assert.equal(erpCodeOf('payment_schedule_method', 'V08'), 'BC527370');
  assert.equal(erpCodeOf('contract_package_division', 'V02'), 'SD707300');
  assert.equal(erpCodeOf('contract_package_type', 'V14'), 'SD700998');
  assert.equal(erpCodeOf('contract_package_detail', 'V22'), 'SD702120');
  assert.equal(erpCodeOf('contract_currency', 'KRW'), 'BC400KRW');
});

test('a choice without an ERP code gives null, never a guess', () => {
  assert.equal(erpCodeOf('contract_package_type', 'V15'), null);
  assert.equal(erpCodeOf('order_type', 'V07'), null);
  assert.equal(erpCodeOf('order_delivery_type', null), null);
  assert.equal(erpCodeOf('contract_currency', 'krw'), null);
  assert.equal(erpCodeOf('unknown_group', 'V01'), null);
});

test('no two CRM codes of a group share an ERP code', () => {
  for (const [g, m] of Object.entries(SEND_CODE_MAPS)) assert.equal(new Set(Object.values(m)).size, Object.keys(m).length, g);
});
