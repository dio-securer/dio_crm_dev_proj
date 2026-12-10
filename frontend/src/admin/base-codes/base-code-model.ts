// The base code admin screen's model: a company's code group in the ERP's shape (main_cd + sub_cd), rows a person edits,
// and the import preview. The server checks every change again (code format, permission, the company).
export interface BaseCode { mainCd: string; subCd: string; nameKo: string; nameEn: string; useYn: boolean; sortNo: number; origin: 'ERP' | 'CRM'; importedAt?: string | null }
export interface BaseCodeGroup { mainCd: string; nameKo: string; nameEn: string }
export interface ImportPlan { add: BaseCode[]; change: BaseCode[]; turnOff: BaseCode[] }
export type RowProblem = 'subCd' | 'name' | 'sortNo' | 'duplicate';

export const MAIN_CD = /^[A-Z][A-Z0-9_]{0,19}$/;
const SUB_CD = /^[A-Za-z0-9_]{1,30}$/;

const same = (a: BaseCode, b: BaseCode) => a.nameKo === b.nameKo && a.nameEn === b.nameEn && a.useYn === b.useYn && a.sortNo === b.sortNo;
/** The rows that differ from what the server sent (new rows included). */
export const changedRows = (saved: readonly BaseCode[], rows: readonly BaseCode[]): BaseCode[] =>
  rows.filter(r => { const s = saved.find(x => x.subCd === r.subCd); return !s || !same(s, r); });

/** What keeps a row from being saved. */
export function rowProblems(rows: readonly BaseCode[], row: BaseCode): RowProblem[] {
  const out: RowProblem[] = [];
  if (!SUB_CD.test(row.subCd)) out.push('subCd');
  if (!row.nameKo.trim() || !row.nameEn.trim()) out.push('name');
  if (!Number.isSafeInteger(row.sortNo)) out.push('sortNo');
  if (rows.filter(r => r.subCd === row.subCd).length > 1) out.push('duplicate');
  return out;
}

/** A new row after the last one, made by a person. */
export const newRow = (mainCd: string, rows: readonly BaseCode[]): BaseCode =>
  ({ mainCd, subCd: '', nameKo: '', nameEn: '', useYn: true, sortNo: rows.reduce((m, r) => Math.max(m, r.sortNo), 0) + 1, origin: 'CRM' });

export const planCounts = (p: ImportPlan) => ({ add: p.add.length, change: p.change.length, turnOff: p.turnOff.length });
