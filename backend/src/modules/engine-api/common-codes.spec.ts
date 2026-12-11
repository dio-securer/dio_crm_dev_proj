// Common codes service: admin edits, the usable list for choice fields, and the ERP import (preview, then apply), each on the
// actor's own company. PGlite, synthetic.
import { pgliteDb } from '../../../test/support/pglite-db';
import type { TestDb } from '../../../test/support/pglite-db';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { CommonCodeStore } from '../../database/crm-common-code';
import { CommonCodes } from './common-codes';

const ADMIN = { userId: 'ad', companyId: 1, permissions: ['config.edit'] };
const USER = { userId: 'u', companyId: 1, permissions: [] };

describe('common codes', () => {
  let db: TestDb;
  let codes: CommonCodes;
  beforeEach(async () => {
    db = await pgliteDb();
    await db.script(`CREATE TABLE crm_company(company_id bigint PRIMARY KEY, company_code varchar(30) NOT NULL);
      INSERT INTO crm_company VALUES (1, '01'), (2, '49');`);
    codes = new CommonCodes(db);
    const r = (k: string, sub: string, title: string, use = '1', co = '01') => ({ key: k, data: { co_cd: co, main_cd: 'BC527', sub_cd: sub, title, use_yn: use }, stamp: null, flag: null });
    await db.transaction(q => new ErpRowStore().upsert(q, 'BCA200V_CRM', [r('1', '310', 'Cash'), r('2', '320', 'Card'), r('3', '999', 'PT', '1', '49')]));
  });
  afterEach(() => db.close());

  it('previews then applies an import, records it, and a second import changes nothing', async () => {
    const p = await codes.preview(ADMIN, 'BC527');
    expect([p.source, p.plan.add.map(c => c.subCd)]).toEqual(['BCA200V_CRM', ['310', '320']]);
    expect(await codes.list(ADMIN, 'BC527', false)).toEqual([]);
    expect(await codes.apply(ADMIN, 'BC527')).toEqual({ source: 'BCA200V_CRM', added: 2, changed: 0, turnedOff: 0 });
    expect((await codes.list(USER, 'BC527', true)).map(c => [c.subCd, c.nameKo, c.origin])).toEqual([['310', 'Cash', 'ERP'], ['320', 'Card', 'ERP']]);
    expect(await codes.apply(ADMIN, 'BC527')).toMatchObject({ added: 0, changed: 0, turnedOff: 0 });
    expect((await db.transaction(q => new CommonCodeStore().imports(q, '01'))).map(i => i.added)).toEqual([0, 2]);
  });

  it('keeps a person\'s English name and order through a later ERP rename, and a person\'s code stays CRM', async () => {
    await codes.apply(ADMIN, 'BC527');
    await codes.save(ADMIN, { mainCd: 'BC527', subCd: '310', nameKo: 'Cash', nameEn: 'Cash payment', useYn: true, sortNo: 9 });
    await codes.save(ADMIN, { mainCd: 'BC527', subCd: 'X1', nameKo: 'Mine', nameEn: 'Mine', useYn: true, sortNo: 1 });
    await db.transaction(q => new ErpRowStore().upsert(q, 'BCA200V_CRM', [{ key: '1', data: { co_cd: '01', main_cd: 'BC527', sub_cd: '310', title: 'Cash now', use_yn: '1' }, stamp: null, flag: null }]));
    expect(await codes.apply(ADMIN, 'BC527')).toMatchObject({ changed: 1 });
    const all = await codes.list(ADMIN, 'BC527', false);
    expect(all.find(c => c.subCd === '310')).toMatchObject({ nameKo: 'Cash now', nameEn: 'Cash payment', sortNo: 9, origin: 'ERP' });
    expect(all.find(c => c.subCd === 'X1')).toMatchObject({ origin: 'CRM' });
  });

  it('refuses admin work without config.edit, and a bad code', async () => {
    await expect(codes.preview(USER, 'BC527')).rejects.toThrow('FORBIDDEN');
    await expect(codes.list(USER, 'BC527', false)).rejects.toThrow('FORBIDDEN');
    await expect(codes.save(ADMIN, { mainCd: 'bad cd', subCd: '1', nameKo: 'a', nameEn: 'a', useYn: true, sortNo: 0 })).rejects.toThrow('BAD_CODE');
    await expect(codes.groups({ ...USER, companyId: undefined })).rejects.toThrow('NO_COMPANY');
  });

  it('F13-307: previews then applies a pasted list of several main codes, into the actor\'s company only', async () => {
    const text = 'base_cd\tmain_cd\tsub_cd\ttitle\tuse_yn\nBC9121\tBC912\t1\tBranch\t1\nSD707100\tSD707\t100\tGeneral\t1\nSD707300\tSD707\t300\tECO\t0\n';
    const p = await codes.pasted(ADMIN, text, false);
    expect(p.map(x => [x.mainCd, x.plan.add.length])).toEqual([['BC912', 1], ['SD707', 2]]);
    expect(await codes.list(ADMIN, 'SD707', false)).toEqual([]);
    await codes.pasted(ADMIN, text, true);
    expect((await codes.list(USER, 'SD707', true)).map(c => c.subCd)).toEqual(['100']);
    expect((await codes.groups(ADMIN)).map(g => g.mainCd)).toEqual(['BC912', 'SD707']);
    expect(await codes.list({ ...ADMIN, companyId: 2 }, 'SD707', false)).toEqual([]);
    await expect(codes.pasted(USER, text, true)).rejects.toThrow('FORBIDDEN');
    await expect(codes.pasted(ADMIN, 'no header', false)).rejects.toThrow('BAD_CODE');
  });
});
