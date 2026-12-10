// Common codes (crm_common_code): a company's code lists in the ERP's own shape, edited by people and filled by imports.
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';
import { CommonCodeStore } from './crm-common-code';

describe('common code store', () => {
  let db: TestDb;
  const store = new CommonCodeStore();
  beforeEach(async () => { db = await pgliteDb(); });
  afterEach(() => db.close());

  it('saves codes of a company and group, lists them in order, and turns a code off instead of deleting', async () => {
    await db.transaction(q => store.saveGroup(q, { companyCode: '01', mainCd: 'BC527', nameKo: '결제', nameEn: 'Payment' }));
    await db.transaction(q => store.save(q, { companyCode: '01', mainCd: 'BC527', subCd: '320', nameKo: '카드', nameEn: 'Card', useYn: true, sortNo: 2, origin: 'CRM' }));
    await db.transaction(q => store.save(q, { companyCode: '01', mainCd: 'BC527', subCd: '310', nameKo: '현금', nameEn: 'Cash', useYn: true, sortNo: 1, origin: 'CRM' }));
    await db.transaction(q => store.save(q, { companyCode: '49', mainCd: 'BC527', subCd: '999', nameKo: 'x', nameEn: 'x', useYn: true, sortNo: 1, origin: 'CRM' }));
    await db.transaction(q => store.save(q, { companyCode: '01', mainCd: 'BC527', subCd: '320', nameKo: '카드', nameEn: 'Card', useYn: false, sortNo: 2, origin: 'CRM' }));
    const all = await db.transaction(q => store.list(q, '01', 'BC527'));
    expect(all.map(c => [c.subCd, c.useYn])).toEqual([['310', true], ['320', false]]);
    expect((await db.transaction(q => store.list(q, '01', 'BC527', true))).map(c => c.subCd)).toEqual(['310']);
    expect((await db.transaction(q => store.groups(q, '01'))).map(g => g.mainCd)).toEqual(['BC527']);
  });

  it('refuses a bad code shape', async () => {
    await expect(db.transaction(q => store.save(q, { companyCode: '01', mainCd: 'bc 5', subCd: '1', nameKo: 'a', nameEn: 'a', useYn: true, sortNo: 0, origin: 'CRM' }))).rejects.toThrow('bad common code');
  });
});
