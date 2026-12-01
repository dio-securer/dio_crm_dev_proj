// The rule editor's calls to the engine's metadata routes (F7-4). The server decides who may read, stage, publish and roll
// back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { apiGet, apiPost } from '../../api';
import { failure } from '../screen/screen-api';
import type { ChangedFile, StageResult } from '../screen/screen-api';
import type { EditorField, Locale, RuleFile } from './rule-model';

export const RULES = '/api/engine/metadata/rules';
export interface RuleEditorModel {
  object: string; label: string; rules: RuleFile[]; fields: EditorField[]; actions: { key: string; label: string }[];
  messages: Record<string, Record<string, string>>; publishedVersionId: number; canPublish: boolean;
}
const at = (object: string) => `${RULES}/${encodeURIComponent(object)}`;
export const readRules = (object: string, locale: string) => apiGet<RuleEditorModel>(`${at(object)}?locale=${encodeURIComponent(locale)}`);

export async function stageRules(object: string, body: { rules: RuleFile[]; messages: Record<string, Record<Locale, string>>; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(at(object), body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const ruleFiles = (object: string, id: number) => apiGet<{ files: ChangedFile[] }>(`${at(object)}/versions/${id}/files`);
