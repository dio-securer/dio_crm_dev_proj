// The route of the menu editor (F12-3): /engine-admin/menu. It only connects the editor to the engine's metadata routes; the
// server decides who may read, stage, publish and roll back.
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { publishVersion, rollbackVersion } from '../screen/screen-api';
import { MenuEditor } from './MenuEditor';
import { menuFiles, readMenuIndex, readMenuPreview, stageMenu } from './menu-api';

export function MenuEditorScreen() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const index = useQuery({ queryKey: ['menu-editor'], queryFn: readMenuIndex, retry: false });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return <main role="alert">{index.error instanceof ApiError && index.error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: index.error instanceof ApiError ? index.error.errorCode ?? index.error.statusCode : (index.error as Error).message })}</main>;
  const m = index.data;
  const locale = normalizeLocale(i18n.language) ?? DEFAULT_LOCALE;
  return (
    <main>
      <MenuEditor key={m.publishedVersionId} model={m}
        reload={() => { void client.invalidateQueries({ queryKey: ['menu-editor'] }); void client.invalidateQueries({ queryKey: ['engine-menu'] }); }}
        preview={(role, companyCode) => readMenuPreview(role, companyCode, locale)}
        actions={{
          stage: (changes, note) => stageMenu({ changes, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await menuFiles(id)).files,
        }} />
    </main>
  );
}
