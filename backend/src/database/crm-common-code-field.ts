// F13-304: the common codes that commonCode fields offer, for one company: crm_base_code rows of the main codes asked,
// as the engine reads them (code = main + sub, the ERP code). Read only.
import type { CommonCodeValue } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { CommonCodeStore } from './crm-common-code';

/** The table keeps a Korean name and an English one (crm_base_code.name_ko, name_en). */
const KO = 'ko-KR', EN = 'en-US';

export interface CommonCodeSource { codes(companyCode: string, mains: readonly string[]): Promise<Map<string, CommonCodeValue[]>> }

export class CompanyCommonCodes implements CommonCodeSource {
  private readonly store = new CommonCodeStore();
  constructor(private readonly db: { query: MetaQuery }) {}

  async codes(companyCode: string, mains: readonly string[]): Promise<Map<string, CommonCodeValue[]>> {
    const out = new Map<string, CommonCodeValue[]>();
    for (const main of new Set(mains)) {
      const rows = await this.store.list(this.db.query.bind(this.db), companyCode, main);
      out.set(main, rows.map(r => ({ code: r.mainCd + r.subCd, names: { [KO]: r.nameKo, [EN]: r.nameEn }, active: r.useYn, order: r.sortNo })));
    }
    return out;
  }
}
