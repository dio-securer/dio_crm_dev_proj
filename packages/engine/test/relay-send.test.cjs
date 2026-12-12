// F13b-5: the send plan. Nothing is written to the relay DB unless all three switches are on, and even then only for an
// interface with a relay table and a column map (account, contract, payment plan, order; direct work has none yet).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SEND_INTERFACES, planSend } = require('../dist');

const off = { enabled: false, interfaces: [], forReal: false };
const on = { enabled: true, interfaces: ['IF-ERP-002'], forReal: true };

test('the request interfaces and their relay tables', () => {
  assert.deepEqual(SEND_INTERFACES.map(i => [i.code, i.table]), [['IF-ERP-002', 'BCV100_CRM'], ['IF-ERP-004', 'SSF100_CRM'],
    ['IF-ERP-007', 'SDB100_CRM'], ['IF-ERP-011', 'SDC130_CRM'], ['IF-ERP-012', 'SDC710_CRM']]);
});

test('with the switches off every waiting request is only previewed', () => {
  const p = planSend([{ code: 'IF-ERP-002', waiting: 3 }, { code: 'IF-ERP-012', waiting: 1 }, { code: 'IF-X', waiting: 2 }], off);
  assert.equal(p.mode, 'PREVIEW');
  assert.deepEqual(p.items, [{ code: 'IF-ERP-002', table: 'BCV100_CRM', waiting: 3, action: 'WOULD_SEND' },
    { code: 'IF-ERP-012', table: 'SDC710_CRM', waiting: 1, action: 'WOULD_SEND' }, { code: 'IF-X', table: null, waiting: 2, action: 'NOT_A_SEND_INTERFACE' }]);
});

test('all three switches on send only the interfaces switched on that have a column map', () => {
  const p = planSend([{ code: 'IF-ERP-002', waiting: 1 }, { code: 'IF-ERP-004', waiting: 1 }], on);
  assert.equal(p.mode, 'SEND');
  assert.deepEqual(p.items.map(i => i.action), ['SEND', 'NOT_SWITCHED_ON']);
  const direct = planSend([{ code: 'IF-ERP-012', waiting: 1 }], { ...on, interfaces: ['IF-ERP-012'] });
  assert.equal(direct.mode, 'PREVIEW');
  assert.deepEqual(direct.items.map(i => i.action), ['NO_COLUMN_MAP']);
});

test('one switch off keeps the preview', () => {
  for (const s of [{ ...on, enabled: false }, { ...on, forReal: false }, { ...on, interfaces: [] }]) {
    assert.equal(planSend([{ code: 'IF-ERP-002', waiting: 1 }], s).items[0].action, 'WOULD_SEND');
  }
});
