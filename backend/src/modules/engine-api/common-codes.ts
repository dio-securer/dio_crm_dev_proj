// Common codes for the admin screen and the choice fields: a company's code groups and codes (crm_base_code; crm_common_code is the older legacy list), people's edits,
// and the import from the ERP (preview, then apply). Admin work needs config.edit; reading the usable codes needs a sign-in.
// Each actor works on its own company's codes.
import { ADMIN_PERMISSIONS, parsePastedCodes, planCodeImport } from '@dio-crm/engine';
import type { CodeImportPlan } from '@dio-crm/engine';
import type { MetaQuery } from '../../database/crm-meta-version-store';
import { CommonCodeStore } from '../../database/crm-common-code';
import type { CommonCode, CommonCodeGroup } from '../../database/crm-common-code';
import { erpCodeRows } from '../../database/crm-common-code-source';

export interface CodeActor { userId: string; companyId?: number; permissions: string[] }
export class CommonCodeError extends Error { constructor(readonly code: 'FORBIDDEN' | 'NO_COMPANY' | 'BAD_CODE') { super(code); } }
/** A pasted list is at most this many characters (the head office's lists are a few hundred lines). */
const PASTE_MAX = 2_000_000;
type Db = { transaction<T>(work: (q: MetaQuery) => Promise<T>): Promise<T> };

export class CommonCodes {
  private readonly store = new CommonCodeStore();
  constructor(private readonly db: Db) {}

  private async company(q: MetaQuery, actor: CodeActor): Promise<string> {
    if (actor.companyId === undefined) throw new CommonCodeError('NO_COMPANY');
    const [r] = (await q(`SELECT "company_code" FROM "crm_company" WHERE "company_id" = @id`, { id: actor.companyId })).recordset;
    if (!r?.company_code) throw new CommonCodeError('NO_COMPANY');
    return String(r.company_code);
  }
  private edit(actor: CodeActor) { if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new CommonCodeError('FORBIDDEN'); }
  private wrap<T>(work: () => Promise<T>): Promise<T> {
    return work().catch(e => { throw e instanceof CommonCodeError || !/^bad common code/.test((e as Error).message) ? e : new CommonCodeError('BAD_CODE'); });
  }

  async groups(actor: CodeActor): Promise<CommonCodeGroup[]> { return this.db.transaction(async q => this.store.groups(q, await this.company(q, actor))); }
  /** usable: what a choice field offers (any signed-in user); all: the admin list. */
  async list(actor: CodeActor, mainCd: string, usable: boolean): Promise<CommonCode[]> {
    if (!usable) this.edit(actor);
    return this.wrap(() => this.db.transaction(async q => this.store.list(q, await this.company(q, actor), mainCd, usable)));
  }
  async saveGroup(actor: CodeActor, g: Omit<CommonCodeGroup, 'companyCode'>): Promise<void> {
    this.edit(actor);
    return this.wrap(() => this.db.transaction(async q => this.store.saveGroup(q, { ...g, companyCode: await this.company(q, actor) })));
  }
  /** A person's edit: never changes the ERP columns or the origin of an existing code. */
  async save(actor: CodeActor, c: Pick<CommonCode, 'mainCd' | 'subCd' | 'nameKo' | 'nameEn' | 'useYn' | 'sortNo'>): Promise<void> {
    this.edit(actor);
    return this.wrap(() => this.db.transaction(async q => {
      const companyCode = await this.company(q, actor);
      const was = (await this.store.list(q, companyCode, c.mainCd)).find(x => x.subCd === c.subCd);
      await this.store.save(q, { ...c, companyCode, origin: was?.origin ?? 'CRM' });
    }));
  }

  /** What an import from the ERP would do, nothing written. */
  async preview(actor: CodeActor, mainCd: string): Promise<{ source: string; plan: CodeImportPlan }> {
    this.edit(actor);
    return this.wrap(() => this.db.transaction(async q => this.plan(q, await this.company(q, actor), mainCd)));
  }
  /** Applies the import as it is now (computed again in the same transaction) and records it. */
  async apply(actor: CodeActor, mainCd: string): Promise<{ source: string; added: number; changed: number; turnedOff: number }> {
    this.edit(actor);
    return this.wrap(() => this.db.transaction(async q => {
      const companyCode = await this.company(q, actor);
      const { source, plan } = await this.plan(q, companyCode, mainCd);
      for (const c of [...plan.add, ...plan.change, ...plan.turnOff]) await this.store.save(q, { ...c, companyCode, mainCd, erpName: c.erpName ?? null });
      const run = { added: plan.add.length, changed: plan.change.length, turnedOff: plan.turnOff.length };
      await this.store.recordImport(q, { companyCode, mainCd, source, actor: actor.userId, ...run });
      return { source, ...run };
    }));
  }
  /** F13-307: an ERP list pasted by a person (several main codes at once): what it would do, or (apply) do it. */
  async pasted(actor: CodeActor, text: unknown, apply: boolean): Promise<{ mainCd: string; plan: CodeImportPlan }[]> {
    this.edit(actor);
    if (typeof text !== 'string' || text.length > PASTE_MAX) throw new CommonCodeError('BAD_CODE');
    const byMain = parsePastedCodes(text);
    if (!byMain.size) throw new CommonCodeError('BAD_CODE');
    return this.wrap(() => this.db.transaction(async q => {
      const companyCode = await this.company(q, actor), out = [];
      const known = new Set((await this.store.groups(q, companyCode)).map(g => g.mainCd));
      for (const [mainCd, rows] of byMain) {
        const plan = planCodeImport(await this.store.list(q, companyCode, mainCd), rows);
        out.push({ mainCd, plan });
        if (!apply) continue;
        // A main code new to the company gets a group named by its code; a person names it on the screen.
        if (!known.has(mainCd)) await this.store.saveGroup(q, { companyCode, mainCd, nameKo: mainCd, nameEn: mainCd });
        for (const c of [...plan.add, ...plan.change, ...plan.turnOff]) await this.store.save(q, { ...c, companyCode, mainCd, erpName: c.erpName ?? null });
        await this.store.recordImport(q, { companyCode, mainCd, source: 'PASTE', actor: actor.userId, added: plan.add.length, changed: plan.change.length, turnedOff: plan.turnOff.length });
      }
      return out;
    }));
  }

  private async plan(q: MetaQuery, companyCode: string, mainCd: string) {
    const existing = await this.store.list(q, companyCode, mainCd);
    const { source, rows } = await erpCodeRows(q, companyCode, mainCd);
    return { source, plan: planCodeImport(existing, rows) };
  }
}
