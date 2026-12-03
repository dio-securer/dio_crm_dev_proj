// The route of the dictionary editor (F12-6): /engine-admin/terms. It only connects the editor to the engine's metadata
// routes; the server decides who may read, stage, publish and roll back.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { publishVersion, rollbackVersion } from '../screen/screen-api';
import { TermEditor } from './TermEditor';
import { readTermIndex, readTerms, stageTerms, termFiles } from './term-api';
import type { TermQuery } from './term-api';

export function TermEditorScreen() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [query, setQuery] = useState<TermQuery>({ prefix: 'menu' });
  const index = useQuery({ queryKey: ['term-editor'], queryFn: readTermIndex, retry: false });
  const page = useQuery({ queryKey: ['term-editor', query], queryFn: () => readTerms(query), retry: false, enabled: !!(query.prefix || query.q) });
  if (index.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (index.error) return <main role="alert">{index.error instanceof ApiError && index.error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: index.error instanceof ApiError ? index.error.errorCode ?? index.error.statusCode : (index.error as Error).message })}</main>;
  const m = index.data;
  return (
    <main>
      <TermEditor key={`${m.publishedVersionId}/${JSON.stringify(query)}`} index={m} page={page.data} query={query} onQuery={setQuery}
        // After a publish every screen reads its texts again (menus, engine screens), so the new words show at once.
        reload={() => { void client.invalidateQueries(); }}
        actions={{
          stage: (changes, note) => stageTerms({ changes, baseVersionId: m.publishedVersionId, ...(note ? { note } : {}) }),
          publish: publishVersion, rollback: rollbackVersion,
          files: async id => (await termFiles(id)).files,
        }} />
    </main>
  );
}
