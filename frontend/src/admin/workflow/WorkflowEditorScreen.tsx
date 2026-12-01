// The route of the workflow editor (F4-5): /engine-admin/workflow/:object. It only connects the editor to the engine's
// metadata routes (F4-4); the server decides who may read, stage, publish and roll back.
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { ApiError, apiGet, apiPost } from '../../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { WorkflowEditor } from './WorkflowEditor';
import type { StageResult } from './WorkflowEditor';
import type { EditorModel, Workflow } from './workflow-model';

const W = '/api/engine/metadata/workflows', V = '/api/engine/metadata/versions';

/** `baseVersionId` (F6-1): the published version the editor read; the server refuses (409 STALE_BASE) once another was published. */
export async function stageWorkflow(object: string, workflow: Workflow, note: string, baseVersionId?: number): Promise<StageResult> {
  try { return { ok: true, id: (await apiPost<{ id: number }>(`${W}/${encodeURIComponent(object)}`, { workflow, ...(note ? { note } : {}), ...(baseVersionId !== undefined ? { baseVersionId } : {}) })).id }; }
  catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return { ok: false, code: e.errorCode ?? String(e.statusCode), issues: Array.isArray(e.details) ? (e.details as Extract<StageResult, { ok: false }>['issues']) : [] };
  }
}

export function WorkflowEditorScreen() {
  const { t, i18n } = useTranslation();
  const object = useParams().object ?? '';
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const model = useQuery({ queryKey: ['workflow-editor', object, locale], queryFn: () => apiGet<EditorModel>(`${W}/${encodeURIComponent(object)}?locale=${locale}`), retry: false });
  if (model.isPending) return <main role="status">{t('workflowEditor.loading')}</main>;
  if (model.error) return <main role="alert">{model.error instanceof ApiError && model.error.statusCode === 403 ? t('workflowEditor.denied') : t('workflowEditor.error', { code: model.error instanceof ApiError ? model.error.errorCode ?? model.error.statusCode : model.error.message })}</main>;
  return (
    <main>
      <WorkflowEditor key={`${object}/${locale}`} model={model.data} stage={(w, note) => stageWorkflow(object, w, note, model.data.publishedVersionId)}
        publish={id => apiPost<{ id: number }>(`${V}/${id}/publish`, {})} rollback={() => apiPost<{ id: number }>(`${V}/rollback`, {})} />
    </main>
  );
}
