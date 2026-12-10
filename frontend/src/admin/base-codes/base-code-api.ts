// The base code admin screen's calls (api/engine/base-codes). The server decides who may read and change; the actor's company only.
import { apiGet, apiPost, apiPut } from '../../api';
import type { BaseCode, BaseCodeGroup, ImportPlan } from './base-code-model';

export const BASE_CODES = '/api/engine/base-codes';
const g = (main: string) => `${BASE_CODES}/${encodeURIComponent(main)}`;
export const readGroups = () => apiGet<BaseCodeGroup[]>(BASE_CODES);
export const readCodes = (main: string) => apiGet<BaseCode[]>(`${g(main)}?all=1`);
export const saveGroup = (main: string, nameKo: string, nameEn: string) => apiPut<void>(g(main), { nameKo, nameEn });
export const saveCode = (c: BaseCode) => apiPut<void>(`${g(c.mainCd)}/${encodeURIComponent(c.subCd)}`, { nameKo: c.nameKo, nameEn: c.nameEn, useYn: c.useYn, sortNo: c.sortNo });
export const previewImport = (main: string) => apiGet<{ source: string; plan: ImportPlan }>(`${g(main)}/import/preview`);
export const applyImport = (main: string) => apiPost<{ source: string; added: number; changed: number; turnedOff: number }>(`${g(main)}/import`, {});
