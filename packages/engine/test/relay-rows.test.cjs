// F13b-3: the receive interfaces and the key of a relay row.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RECEIVE_INTERFACES, rowKeyOf } = require('../dist');

test('the nine receive tables with a stamp, each with the primary key seen on 158', () => {
  assert.deepEqual(RECEIVE_INTERFACES.map(i => i.table).sort(),
    ['DMA100_CRM', 'DMG150_CRM', 'DMG900_CRM', 'LEM300_CRM', 'SDB150_CRM', 'SDC100_SUM_CRM', 'SDC450_CRM', 'SDD100_CRM', 'SDE100_CRM']);
  assert.deepEqual(RECEIVE_INTERFACES.find(i => i.table === 'SDB150_CRM').key, ['co_cd', 'so_no', 'so_sq']);
  for (const i of RECEIVE_INTERFACES) assert.equal(i.stamp, 'itrg_cdt');
  assert.equal(RECEIVE_INTERFACES.find(i => i.table === 'DMA100_CRM').everyMin, 1440);
  assert.equal(RECEIVE_INTERFACES.find(i => i.table === 'SDE100_CRM').everyMin, 60);
});

test('the row key joins the key values in key order, case of the column names ignored, and refuses a missing one', () => {
  assert.equal(rowKeyOf({ CO_CD: '01', so_no: 'S1', so_sq: '2' }, ['co_cd', 'so_no', 'so_sq']), '["01","S1","2"]');
  assert.throws(() => rowKeyOf({ co_cd: '01', so_no: null }, ['co_cd', 'so_no']), /key/);
});
