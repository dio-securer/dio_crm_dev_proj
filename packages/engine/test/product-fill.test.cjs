// F16-6: one ERP item (DMA100_CRM) -> the product values, and what a fill does with it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { productOf, decideFill } = require('../dist');

const row = (more = {}) => ({ itm_cd: ' IMP-001 ', itm_nm: 'Implant 4.0', model_cd: 'M4', spec_size: '4.0x10', grp1_nm: 'Implant', grp2_nm: null, grp3_nm: '',
  so_grp1_nm: 'Fixture', so_grp2_nm: null, order_yn: 'Y', end_yn: 'N', st_qty: '12.000000', ...more });
const item = (more = {}, flag = null, gone = false) => ({ data: row(more), flag, gone });

test('an ERP item becomes product values: trimmed code, names, flags, stock, source ERP', () => {
  assert.deepEqual(productOf(item()), { name: 'Implant 4.0', item_code: 'IMP-001', model: 'M4', spec: '4.0x10', group1: 'Implant', group2: null, group3: null,
    order_group1: 'Fixture', order_group2: null, orderable: true, discontinued: false, stock: 12, source: 'ERP' });
  assert.equal(productOf(item({ itm_cd: ' ' })), undefined);
  assert.equal(productOf(item({ itm_nm: null })).name, 'IMP-001');
  // Deleted in the ERP or gone from the relay table: kept, but no longer orderable.
  assert.equal(productOf(item({}, 'D')).orderable, false);
  assert.equal(productOf(item({}, null, true)).orderable, false);
  assert.equal(productOf(item({ order_yn: 'N' })).orderable, false);
});

test('a fill creates only orderable, current items and updates only what changed', () => {
  assert.equal(decideFill(item(), undefined).kind, 'create');
  assert.equal(decideFill(item({ end_yn: 'Y' }), undefined).kind, 'skip');
  assert.equal(decideFill(item({ order_yn: 'N' }), undefined).kind, 'skip');
  const stored = { ...productOf(item()), stock: '12' };
  assert.deepEqual(decideFill(item(), stored), { kind: 'skip' });
  assert.deepEqual(decideFill(item({ st_qty: '3', end_yn: 'Y' }), stored), { kind: 'update', values: { discontinued: true, stock: 3 } });
  assert.deepEqual(decideFill(item({}, 'D'), stored), { kind: 'update', values: { orderable: false } });
});
