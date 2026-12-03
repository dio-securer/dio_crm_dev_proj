// The menu editor's calls to the engine's metadata routes (F12-3, F12-4). The server decides who may read, stage, publish and
// roll back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { apiGet, apiPost } from '../../api';
import { failure } from '../screen/screen-api';
import type { ChangedFile, StageResult } from '../screen/screen-api';
import type { MenuChange, MenuIndex } from './menu-model';

export const MENU = '/api/engine/metadata/menu';
export const readMenuIndex = () => apiGet<MenuIndex>(MENU);
export interface PreviewItem { id: string; label: string; to?: string; mobile?: number; children: PreviewItem[] }
export interface MenuPreview {
  role: string; companyId: number; menu?: { tree: PreviewItem[]; mobile: PreviewItem[]; more: PreviewItem[] };
  objects: { object: string; label: string; companyOff: boolean; read: boolean; create: boolean; edit: boolean; delete: boolean }[];
}
export const readMenuPreview = (role: string, companyId: number, locale: string) =>
  apiGet<MenuPreview>(`${MENU}/preview?${new URLSearchParams({ role, companyId: String(companyId), locale })}`);

export async function stageMenu(body: { changes: MenuChange[]; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(MENU, body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const menuFiles = (id: number) => apiGet<{ files: ChangedFile[] }>(`${MENU}/versions/${id}/files`);
