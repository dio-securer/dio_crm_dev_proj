// F13b-3: the receive interfaces and the key of a relay row.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RECEIVE_INTERFACES, rowKeyOf, minutesUntilNext } = require('../dist');

test('the eleven receive tables with a stamp, each with the primary key seen on 158, and the planned area owner table', () => {
  assert.deepEqual(RECEIVE_INTERFACES.filter(i => !i.optional).map(i => i.table).sort(),
    ['BCV300_CRM', 'DMA100_CRM', 'DMG150_CRM', 'DMG900_CRM', 'LEM300_CRM', 'SDB150_CRM', 'SDC100_SUM_CRM', 'SDC450_CRM', 'SDC991_CRM', 'SDD100_CRM', 'SDE100_CRM']);
  // REQ-7: not on 158 yet; the worker passes over it until the ERP makes it.
  const area = RECEIVE_INTERFACES.find(i => i.table === 'SDA910_CRM');
  assert.deepEqual([area.optional, area.dailyAt, area.key], [true, '07:00', ['co_cd', 'sggu_cd', 'emp_no', 'fr_dt']]);
  assert.deepEqual(RECEIVE_INTERFACES.find(i => i.table === 'SDB150_CRM').key, ['co_cd', 'so_no', 'so_sq']);
  for (const i of RECEIVE_INTERFACES) assert.equal(i.stamp, 'itrg_cdt');
  const at = t => RECEIVE_INTERFACES.find(i => i.table === t);
  assert.deepEqual([at('DMA100_CRM').dailyAt, at('DMG150_CRM').dailyAt, at('DMG900_CRM').dailyAt], ['07:00', '06:57', '06:58']);
  assert.deepEqual(['SDE100_CRM', 'SDD100_CRM', 'SDC450_CRM', 'SDC100_SUM_CRM', 'SDB150_CRM', 'LEM300_CRM', 'BCV300_CRM', 'SDC991_CRM'].map(t => at(t).everyMin), [60, 60, 60, 60, 65, 62, 60, 60]);
});

test('the row key joins the key values in key order, case of the column names ignored, and refuses a missing one', () => {
  assert.equal(rowKeyOf({ CO_CD: '01', so_no: 'S1', so_sq: '2' }, ['co_cd', 'so_no', 'so_sq']), '["01","S1","2"]');
  assert.throws(() => rowKeyOf({ co_cd: '01', so_no: null }, ['co_cd', 'so_no']), /key/);
});

test('the next run: every n minutes, or the next daily time in Korean time; a failure retries within 15 minutes', () => {
  const at = t => RECEIVE_INTERFACES.find(i => i.table === t);
  assert.equal(minutesUntilNext(at('SDB150_CRM'), new Date('2026-12-10T01:00:00Z'), false), 65);
  assert.equal(minutesUntilNext(at('SDB150_CRM'), new Date('2026-12-10T01:00:00Z'), true), 15);
  // 2026-12-10 10:00 KST -> next 07:00 KST is tomorrow, 21 hours away
  assert.equal(minutesUntilNext(at('DMA100_CRM'), new Date('2026-12-10T01:00:00Z'), false), 21 * 60);
  // 06:00 KST -> 07:00 KST the same day
  assert.equal(minutesUntilNext(at('DMA100_CRM'), new Date('2026-12-09T21:00:00Z'), false), 60);
  assert.equal(minutesUntilNext(at('DMA100_CRM'), new Date('2026-12-09T21:00:00Z'), true), 15);
});
