// Common codes: what an import from the ERP does to a company's code group. Pure; the caller previews the plan and applies it.
// - a code new in the ERP list is added (origin ERP), named alike in both languages, after the group's last code;
// - an ERP rename or use change is applied to the Korean name and use; the English name follows only while it still equals
//   the old ERP name (a person's English name stays); the order a person set stays;
// - an ERP code no longer in the list is turned off, never removed (stored records may hold it).
// CRM-made codes are never touched.

export interface ImportedCode { subCd: string; nameKo: string; nameEn: string; useYn: boolean; sortNo: number; origin: 'ERP' | 'CRM'; erpName?: string | null; erpUseYn?: boolean | null }
export interface ErpCodeRow { subCd: string | null; name: string | null; useYn: boolean }
export interface CodeImportPlan { add: ImportedCode[]; change: ImportedCode[]; turnOff: ImportedCode[] }

export function planCodeImport(existing: readonly ImportedCode[], source: readonly ErpCodeRow[]): CodeImportPlan {
  const rows = new Map<string, { name: string; useYn: boolean }>();
  for (const r of source) {
    const sub = (r.subCd ?? '').trim(), name = (r.name ?? '').trim();
    if (!/^[A-Za-z0-9_]{1,30}$/.test(sub) || !name || rows.has(sub)) continue;
    rows.set(sub, { name, useYn: r.useYn });
  }
  const bySub = new Map(existing.map(c => [c.subCd, c]));
  let sort = existing.reduce((m, c) => Math.max(m, c.sortNo), 0);
  const add: ImportedCode[] = [], change: ImportedCode[] = [], turnOff: ImportedCode[] = [];
  for (const [subCd, r] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
    const c = bySub.get(subCd);
    if (!c) { sort += 1; add.push({ subCd, nameKo: r.name, nameEn: r.name, useYn: r.useYn, sortNo: sort, origin: 'ERP', erpName: r.name, erpUseYn: r.useYn }); continue; }
    if (c.origin !== 'ERP' || (c.erpName === r.name && c.erpUseYn === r.useYn)) continue;
    change.push({ ...c, nameKo: r.name, nameEn: c.nameEn === c.erpName ? r.name : c.nameEn, useYn: r.useYn, erpName: r.name, erpUseYn: r.useYn });
  }
  for (const c of existing) if (c.origin === 'ERP' && c.useYn && !rows.has(c.subCd)) turnOff.push({ ...c, useYn: false, erpUseYn: false });
  return { add, change, turnOff };
}

/** Where a code group of the head office's ERP is read from: a receive table copied to crm_erp_row (relay DB 158). Either the
 * code list table BCA200V_CRM (main_cd, sub_cd, title, use_yn) or a table holding one group's codes in a column (SDC991_CRM). */
export interface CodeSource { table: string; code: string; name: string; main?: string; use?: string; prefix?: string }
const BCA200: CodeSource = { table: 'BCA200V_CRM', main: 'main_cd', code: 'sub_cd', name: 'title', use: 'use_yn' };
const SPECIAL: Readonly<Record<string, CodeSource>> = {
  SD700: { table: 'SDC991_CRM', code: 'cont_kind_bc', name: 'cont_kind_bc_nm', prefix: 'SD700' },
  SD702: { table: 'SDC991_CRM', code: 'cont_method_bc', name: 'cont_method_bc_nm', prefix: 'SD702' },
};
export const codeSourceOf = (mainCd: string): CodeSource => SPECIAL[mainCd] ?? BCA200;
