// Common codes: reading an ERP code group from the received relay rows.
import { pgliteDb } from '../../test/support/pglite-db';
import { ErpRowStore } from './crm-erp-rows';
import { erpCodeRows } from './crm-common-code-source';

describe('ERP code rows for a common code import', () => {
  it('reads BCA200V_CRM by group and company, and SDC991_CRM codes without their group prefix', async () => {
    const db = await pgliteDb();
    try {
      const rows = new ErpRowStore(), r = (k: string, data: Record<string, string>) => ({ key: k, data, stamp: null, flag: null });
      await db.transaction(q => rows.upsert(q, 'BCA200V_CRM', [r('1', { co_cd: '01', main_cd: 'BC527', sub_cd: '310', title: 'Cash', use_yn: '1' }),
        r('2', { co_cd: '01', main_cd: 'BC527', sub_cd: '100', title: 'Old', use_yn: '0' }), r('3', { co_cd: '49', main_cd: 'BC527', sub_cd: '999', title: 'PT', use_yn: '1' }),
        r('4', { co_cd: '01', main_cd: 'BC912', sub_cd: '1', title: 'Branch', use_yn: '1' })]));
      await db.transaction(q => rows.upsert(q, 'SDC991_CRM', [r('5', { co_cd: '01', cont_kind_bc: 'SD700100', cont_kind_bc_nm: 'General', cont_method_bc: 'SD702100', cont_method_bc_nm: 'Plain' })]));
      expect(await db.transaction(q => erpCodeRows(q, '01', 'BC527'))).toEqual({ source: 'BCA200V_CRM',
        rows: [{ subCd: '100', name: 'Old', useYn: false }, { subCd: '310', name: 'Cash', useYn: true }] });
      expect(await db.transaction(q => erpCodeRows(q, '01', 'SD700'))).toEqual({ source: 'SDC991_CRM', rows: [{ subCd: '100', name: 'General', useYn: true }] });
      expect((await db.transaction(q => erpCodeRows(q, '01', 'SD702'))).rows).toEqual([{ subCd: '100', name: 'Plain', useYn: true }]);
    } finally { await db.close(); }
  });
});
