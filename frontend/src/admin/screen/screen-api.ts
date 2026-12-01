// The screen editor's calls to the engine's metadata routes (F6-1, F6-4). The server decides who may read, stage, publish
// and roll back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { ApiError, apiGet, apiPost } from '../../api';
import type { EngineUiModel } from '@dio-crm/engine-ui';
import type { NewLabel, ScreenEntry } from './screen-model';

export const SCREENS = '/api/engine/metadata/screens', VERSIONS = '/api/engine/metadata/versions';

export interface ScreenEditorModel {
  object: string; screen: string; screens: string[]; entry: ScreenEntry;
  ui: Omit<EngineUiModel, 'access'>; publishedVersionId: number; canPublish: boolean;
}
export interface EditorIndex { objects: { object: string; label: string; screens: string[]; workflow: boolean }[] }
/** A load-check issue (INVALID_METADATA) or a refusal of the editor's limits (SCREEN_EDIT_NOT_ALLOWED). */
export interface Problem { path: string; code?: string; reason?: string; message?: string; detail?: string }
export type StageResult = { ok: true; id: number } | { ok: false; code: string; problems: Problem[] };
/** `content` null (F7-4): the version removes the file (a rule editor version without rules). */
export interface ChangedFile { path: string; content: string | null }

const at = (object: string, screen: string) => `${SCREENS}/${encodeURIComponent(object)}/${encodeURIComponent(screen)}`;
export const readScreen = (object: string, screen: string, locale: string) => apiGet<ScreenEditorModel>(`${at(object, screen)}?locale=${encodeURIComponent(locale)}`);
export const readIndex = (locale: string) => apiGet<EditorIndex>(`${SCREENS}?locale=${encodeURIComponent(locale)}`);

/** A failure as a code and its problems; anything that is not an API answer is thrown again. */
export function failure(e: unknown): { code: string; problems: Problem[] } {
  if (!(e instanceof ApiError)) throw e;
  return { code: e.errorCode ?? String(e.statusCode), problems: Array.isArray(e.details) ? (e.details as Problem[]) : [] };
}

export async function stageScreen(object: string, screen: string, body: { screen: ScreenEntry; newLabels: NewLabel[]; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(at(object, screen), body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const changedFiles = (object: string, screen: string, id: number) => apiGet<{ files: ChangedFile[] }>(`${at(object, screen)}/versions/${id}/files`);
export const publishVersion = (id: number) => apiPost<{ id: number }>(`${VERSIONS}/${id}/publish`, {});
export const rollbackVersion = () => apiPost<{ id: number }>(`${VERSIONS}/rollback`, {});
