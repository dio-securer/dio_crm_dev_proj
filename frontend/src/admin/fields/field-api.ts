// The field editor's calls to the engine's metadata routes (F8-3). The server decides who may read, stage, publish and roll
// back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { apiGet, apiPost } from '../../api';
import { failure } from '../screen/screen-api';
import type { ChangedFile, StageResult } from '../screen/screen-api';
import type { FieldChange, FieldEditorModel } from './field-model';

export const FIELDS = '/api/engine/metadata/fields';
const at = (object: string) => `${FIELDS}/${encodeURIComponent(object)}`;
export const readFieldObjects = (locale: string) => apiGet<{ objects: { object: string; label: string }[] }>(`${FIELDS}?locale=${encodeURIComponent(locale)}`);
export const readFields = (object: string, locale: string) => apiGet<FieldEditorModel>(`${at(object)}?locale=${encodeURIComponent(locale)}`);

export async function stageFields(object: string, body: { changes: FieldChange[]; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(at(object), body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const fieldFiles = (object: string, id: number) => apiGet<{ files: ChangedFile[] }>(`${at(object)}/versions/${id}/files`);
