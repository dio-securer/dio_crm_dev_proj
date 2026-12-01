// The route of the rule editor (F7-4): /engine-admin/rules/:object opens it, /engine-admin/rules lists the objects. They
// only connect the editor to the engine's metadata routes; the server decides who may read, stage, publish and roll back.
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { publishVersion, readIndex, rollbackVersion } from '../screen/screen-api';
import { RuleEditor } from './RuleEditor';
import { readRules, ruleFiles, stageRules } from './rule-api';
import type { Locale } from './rule-model';

const failed = (t: (k: string, o?: Record<string, unknown>) => string, error: unknown) =>
  <main role="alert">{error instanceof ApiError && error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: error instanceof ApiError ? error.errorCode ?? error.statusCode : (error as Error).message })}</main>;

export function RuleEditorScreen() {
  const { t, i18n } = useTranslation();
  const { object = '' } = useParams();
  const client = useQueryClient();
  const locale = (normalizeLocale(i18n.language) ?? DEFAULT_LOCALE) as Locale;
  const model = useQuery({ queryKey: ['rule-editor', object, locale], queryFn: () => readRules(object, locale), retry: false });
  if (model.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (model.error) return failed(t, model.error);
  const m = model.data;
  return (
    <main>
      <RuleEditor key={`${object}/${locale}/${m.publishedVersionId}`} model={m} locale={locale}
        reload={() => void client.invalidateQueries({ queryKey: ['rule-editor', object] })}
        actions={{
          stage: (body, note) => stageRules(object, { ...body, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await ruleFiles(object, id)).files,
        }} />
    </main>
  );
}

export function RuleIndexScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  const index = useQuery({ queryKey: ['editor-index', locale], queryFn: () => readIndex(locale), retry: false });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return failed(t, index.error);
  return (
    <main className="screen-editor-index" data-editor-index="rules">
      <h2>{t('ruleEditor.index')}</h2>
      <ul>{index.data.objects.map(o => <li key={o.object}><Link to={`/engine-admin/rules/${encodeURIComponent(o.object)}`}>{o.label}</Link></li>)}</ul>
    </main>
  );
}
