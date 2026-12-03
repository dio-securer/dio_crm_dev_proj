// The routes of the code editor (F11-4): /engine-admin/codes lists the code groups, /engine-admin/codes/:group opens one.
// They only connect the editor to the engine's metadata routes; the server decides who may read, stage, publish and roll back.
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { publishVersion, rollbackVersion } from '../screen/screen-api';
import { CodeEditor } from './CodeEditor';
import { codeFiles, readCodeGroup, readCodeIndex, stageCodes } from './code-api';

const failed = (t: (k: string, o?: Record<string, unknown>) => string, error: unknown) =>
  <main role="alert">{error instanceof ApiError && error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: error instanceof ApiError ? error.errorCode ?? error.statusCode : (error as Error).message })}</main>;

export function CodeEditorScreen() {
  const { t } = useTranslation();
  const { group = '' } = useParams();
  const client = useQueryClient();
  const model = useQuery({ queryKey: ['code-editor', group], queryFn: () => readCodeGroup(group), retry: false });
  if (model.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (model.error) return failed(t, model.error);
  const m = model.data;
  return (
    <main>
      <CodeEditor key={`${group}/${m.publishedVersionId}`} model={m}
        reload={() => { void client.invalidateQueries({ queryKey: ['code-editor', group] }); void client.invalidateQueries({ queryKey: ['code-editor-index'] }); }}
        actions={{
          stage: (changes, note) => stageCodes({ changes, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await codeFiles(id)).files,
        }} />
    </main>
  );
}

export function CodeIndexScreen() {
  const { t } = useTranslation();
  const index = useQuery({ queryKey: ['code-editor-index'], queryFn: readCodeIndex, retry: false });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return failed(t, index.error);
  return <CodeIndexView groups={index.data.groups} />;
}

export function CodeIndexView({ groups }: { groups: { key: string; uses: string[]; lock?: string; count: number; active: number }[] }) {
  const { t } = useTranslation();
  return (
    <main className="screen-editor-index" data-editor-index="codes">
      <h2>{t('codeEditor.index')}</h2>
      <p className="screen-editor-hint">{t('codeEditor.hint')}</p>
      <ul>{groups.map(g => (
        <li key={g.key} data-code-group={g.key}>
          <Link to={`/engine-admin/codes/${encodeURIComponent(g.key)}`}><code>{g.key}</code></Link>
          {' '}· {t('codeEditor.count', { active: g.active, count: g.count })}
          {g.uses.length > 0 && <> · {g.uses.join(', ')}</>}
          {g.lock && <> · <em data-code-lock={g.lock}>{t('codeEditor.readOnly')}</em></>}
        </li>))}</ul>
    </main>
  );
}
