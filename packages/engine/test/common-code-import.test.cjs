// Common codes: what an import from the ERP adds, changes and turns off.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planCodeImport } = require('../dist');

const have = (subCd, o = {}) => ({ subCd, nameKo: o.ko ?? subCd, nameEn: o.en ?? subCd, useYn: o.use ?? true, sortNo: o.sort ?? 1, origin: o.origin ?? 'ERP', erpName: o.erp ?? (o.ko ?? subCd), erpUseYn: o.erpUse ?? true });

test('adds new ERP codes after the last one, named alike in both languages', () => {
  const p = planCodeImport([have('100', { sort: 5 })], [{ subCd: '100', name: '100', useYn: true }, { subCd: '200', name: 'Card', useYn: true }]);
  assert.deepEqual(p.add, [{ subCd: '200', nameKo: 'Card', nameEn: 'Card', useYn: true, sortNo: 6, origin: 'ERP', erpName: 'Card', erpUseYn: true }]);
  assert.deepEqual([p.change, p.turnOff], [[], []]);
});

test('an ERP rename or use change is applied; a person\'s English name and order stay; an English name still equal to the old ERP name follows', () => {
  const p = planCodeImport([have('100', { ko: 'Old', en: 'Old', erp: 'Old', sort: 3 }), have('200', { ko: 'A', en: 'Mine', erp: 'A', sort: 9 })],
    [{ subCd: '100', name: 'New', useYn: true }, { subCd: '200', name: 'B', useYn: false }]);
  assert.deepEqual(p.change.map(c => [c.subCd, c.nameKo, c.nameEn, c.useYn, c.sortNo, c.erpName]), [['100', 'New', 'New', true, 3, 'New'], ['200', 'B', 'Mine', false, 9, 'B']]);
});

test('an ERP code gone from the list is turned off, never removed; CRM-made codes and codes already off are left alone', () => {
  const p = planCodeImport([have('100'), have('300', { origin: 'CRM' }), have('400', { use: false })], []);
  assert.deepEqual(p.turnOff.map(c => [c.subCd, c.useYn]), [['100', false]]);
});

test('an unchanged list changes nothing; bad or duplicate source rows are skipped', () => {
  const p = planCodeImport([have('100')], [{ subCd: '100', name: '100', useYn: true }, { subCd: '', name: 'x', useYn: true }, { subCd: '5', name: ' ', useYn: true }]);
  assert.deepEqual([p.add, p.change, p.turnOff], [[], [], []]);
});

test('F13-307 pasted ERP list: rows by main code, NULL is empty, use_yn 0 is off, a bad main is skipped', () => {
  const { parsePastedCodes } = require('../dist/integration');
  const text = 'base_cd\tmain_cd\tsub_cd\ttitle\tord_sq\tuse_yn\nBC527310\tBC527\t310\tCash\t2\t1\r\nBC527100\tBC527\t100\tOld\tNULL\t0\nX\tbad\t1\tx\t1\t1\nBC9121\tBC912\t1\tBranch\t1\t1\n';
  const got = parsePastedCodes(text);
  assert.deepEqual([...got.keys()], ['BC527', 'BC912']);
  assert.deepEqual(got.get('BC527'), [{ subCd: '310', name: 'Cash', useYn: true }, { subCd: '100', name: 'Old', useYn: false }]);
  assert.equal(parsePastedCodes('a\tb\n1\t2').size, 0);
});
