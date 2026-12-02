// The route of the field editor (F8-3): /engine-admin/fields/:object opens it, /engine-admin/fields lists the objects. They
// only connect the editor to the engine's metadata routes; the server decides who may read, stage, publish and roll back.
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { publishVersion, rollbackVersion } from '../screen/screen-api';
import { FieldEditor } from './FieldEditor';
import { fieldFiles, readFieldObjects, readFields, stageFields } from './field-api';

const failed = (t: (k: string, o?: Record<string, unknown>) => string, error: unknown) =>
  <main role="alert">{error instanceof ApiError && error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: error instanceof ApiError ? error.errorCode ?? error.statusCode : (error as Error).message })}</main>;

export function FieldEditorScreen() {
  const { t, i18n } = useTranslation();
  const { object = '' } = useParams();
  const client = useQueryClient();
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const model = useQuery({ queryKey: ['field-editor', object, locale], queryFn: () => readFields(object, locale), retry: false });
  if (model.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (model.error) return failed(t, model.error);
  const m = model.data;
  return (
    <main>
      <FieldEditor key={`${object}/${locale}/${m.publishedVersionId}`} model={m}
        reload={() => void client.invalidateQueries({ queryKey: ['field-editor', object] })}
        actions={{
          stage: (changes, note) => stageFields(object, { changes, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await fieldFiles(object, id)).files,
        }} />
    </main>
  );
}

export function FieldIndexScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const index = useQuery({ queryKey: ['field-editor-index', locale], queryFn: () => readFieldObjects(locale), retry: false });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return failed(t, index.error);
  return (
    <main className="screen-editor-index" data-editor-index="fields">
      <h2>{t('fieldEditor.index')}</h2>
      <ul>{index.data.objects.map(o => <li key={o.object}><Link to={`/engine-admin/fields/${encodeURIComponent(o.object)}`}>{o.label}</Link></li>)}</ul>
    </main>
  );
}
