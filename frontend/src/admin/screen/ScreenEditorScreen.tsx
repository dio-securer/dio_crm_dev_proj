// The routes of the settings editors (F6-3, F6-4): /engine-admin/screens/:object/:screen opens the screen editor;
// /engine-admin/screens and /engine-admin/workflow list what can be opened. They only connect the editors to the engine's
// metadata routes; the server decides who may read, stage, publish and roll back.
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { ScreenEditor } from './ScreenEditor';
import { changedFiles, publishVersion, readIndex, readScreen, rollbackVersion, stageScreen } from './screen-api';

const failed = (t: (k: string, o?: Record<string, unknown>) => string, error: unknown) =>
  <main role="alert">{error instanceof ApiError && error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: error instanceof ApiError ? error.errorCode ?? error.statusCode : (error as Error).message })}</main>;

export function ScreenEditorScreen() {
  const { t, i18n } = useTranslation();
  const { object = '', screen = '' } = useParams();
  const go = useNavigate(), client = useQueryClient();
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const key = ['screen-editor', object, screen, locale];
  const model = useQuery({ queryKey: key, queryFn: () => readScreen(object, screen, locale), retry: false });
  if (model.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (model.error) return failed(t, model.error);
  const m = model.data;
  return (
    <main>
      <ScreenEditor key={`${object}/${screen}/${locale}/${m.publishedVersionId}`} model={m}
        open={s => go(`/engine-admin/screens/${encodeURIComponent(object)}/${encodeURIComponent(s)}`)}
        reload={() => void client.invalidateQueries({ queryKey: ['screen-editor', object] })}
        actions={{
          stage: (draft, note) => stageScreen(object, screen, { screen: draft.entry, newLabels: draft.newLabels, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await changedFiles(object, screen, id)).files,
        }} />
    </main>
  );
}

/** The list of what the screen editor (kind `screens`) or the workflow editor (kind `workflow`) can open. */
export function EditorIndexScreen({ kind }: { kind: 'screens' | 'workflow' }) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const index = useQuery({ queryKey: ['editor-index', locale], queryFn: () => readIndex(locale), retry: false });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return failed(t, index.error);
  const objects = index.data.objects.filter(o => (kind === 'screens' ? o.screens.length > 0 : o.workflow));
  return (
    <main className="screen-editor-index" data-editor-index={kind}>
      <h2>{t(kind === 'screens' ? 'screenEditor.indexScreens' : 'screenEditor.indexWorkflow')}</h2>
      {objects.length === 0 && <p>{t('screenEditor.indexEmpty')}</p>}
      <ul>{objects.map(o => (
        <li key={o.object}><strong>{o.label}</strong>{' '}
          {kind === 'workflow'
            ? <Link to={`/engine-admin/workflow/${encodeURIComponent(o.object)}`}>{t('screenEditor.openWorkflow')}</Link>
            : o.screens.map(s => <Link key={s} to={`/engine-admin/screens/${encodeURIComponent(o.object)}/${encodeURIComponent(s)}`}>{t(`screenEditor.screen_${s}`, { defaultValue: s })}</Link>)}
        </li>))}
      </ul>
    </main>
  );
}
