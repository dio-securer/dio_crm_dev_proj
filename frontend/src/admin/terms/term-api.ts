// The dictionary editor's calls to the engine's metadata routes (F12-6). The server decides who may read, stage, publish and
// roll back; these only shape the answers. A refused stage comes back as a result, never a thrown error.
import { apiGet, apiPost } from '../../api';
import { failure } from '../screen/screen-api';
import type { ChangedFile, StageResult } from '../screen/screen-api';

export interface TermEntry { key: string; texts: Record<string, string>; missing: string[] }
export interface TermIndex { prefixes: { prefix: string; count: number; missing: number }[]; locales: string[]; publishedVersionId: number; canPublish: boolean }
export interface TermPage { entries: TermEntry[]; total: number; publishedVersionId: number; canPublish: boolean }
export interface TermChange { key: string; texts: Record<string, string> }
export interface TermQuery { prefix?: string; q?: string; missing?: boolean }

export const TERMS = '/api/engine/metadata/terms';
export const readTermIndex = () => apiGet<TermIndex>(TERMS);
export function readTerms(query: TermQuery) {
  const q = new URLSearchParams();
  if (query.prefix) q.set('prefix', query.prefix);
  if (query.q) q.set('q', query.q);
  if (query.missing) q.set('missing', 'true');
  return apiGet<TermPage>(`${TERMS}/entries?${q}`);
}
export async function stageTerms(body: { changes: TermChange[]; baseVersionId: number; note?: string }): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(TERMS, body)).id }; }
  catch (e) { return { ok: false, ...failure(e) }; }
}
export const termFiles = (id: number) => apiGet<{ files: ChangedFile[] }>(`${TERMS}/versions/${id}/files`);

/** The change list: for each shown key, the languages whose text changed (trimmed). Empty texts are left to the server to refuse. */
export function termChangesOf(entries: readonly TermEntry[], edited: Record<string, Record<string, string>>): TermChange[] {
  return entries.flatMap(e => {
    const texts = Object.fromEntries(Object.entries(edited[e.key] ?? {}).map(([l, v]) => [l, v.trim()]).filter(([l, v]) => v !== (e.texts[l] ?? '')));
    return Object.keys(texts).length ? [{ key: e.key, texts }] : [];
  });
}
