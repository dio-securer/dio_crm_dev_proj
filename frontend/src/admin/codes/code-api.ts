// The code editor's calls to the engine's metadata routes (F11-4). The server decides who may read, stage, publish and roll
// back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { apiGet, apiPost } from '../../api';
import { failure } from '../screen/screen-api';
import type { ChangedFile, StageResult } from '../screen/screen-api';
import type { CodeChange, CodeGroupModel, CodeIndex } from './code-model';

export const CODES = '/api/engine/metadata/codes';
export const readCodeIndex = () => apiGet<CodeIndex>(CODES);
export const readCodeGroup = (group: string) => apiGet<CodeGroupModel>(`${CODES}/${encodeURIComponent(group)}`);

export async function stageCodes(body: { changes: CodeChange[]; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(CODES, body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const codeFiles = (id: number) => apiGet<{ files: ChangedFile[] }>(`${CODES}/versions/${id}/files`);
