// The route of the base code admin screen: /engine-admin/base-codes/:main? . It only connects the view to the server.
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { BaseCodeView } from './BaseCodeView';
import { applyImport, pastedImport, previewImport, readCodes, readGroups, saveCode } from './base-code-api';
import { PasteImport } from './PasteImport';

export function BaseCodeScreen() {
  const { t } = useTranslation();
  const { main = '' } = useParams();
  const go = useNavigate();
  const client = useQueryClient();
  const groups = useQuery({ queryKey: ['base-code-groups'], queryFn: readGroups, retry: false });
  const codes = useQuery({ queryKey: ['base-codes', main], queryFn: () => (main ? readCodes(main) : Promise.resolve([])), retry: false });
  const error = groups.error ?? codes.error;
  if (error) return <main role="alert">{error instanceof ApiError && error.statusCode === 403 ? t('screenEditor.denied') : t('baseCode.failed', { code: error instanceof ApiError ? error.errorCode ?? error.statusCode : (error as Error).message })}</main>;
  if (groups.isPending || codes.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  const reload = () => { void client.invalidateQueries({ queryKey: ['base-codes', main] }); };
  return (
    <main>
      <BaseCodeView key={`${main}/${codes.dataUpdatedAt}`} groups={groups.data ?? []} main={main} codes={codes.data ?? []}
        onPick={m => go(`/engine-admin/base-codes/${encodeURIComponent(m)}`)}
        onSave={async rows => { for (const r of rows) await saveCode(r); reload(); }}
        onPreview={() => previewImport(main)}
        onApply={async () => { const r = await applyImport(main); reload(); return r; }} />
      <PasteImport run={pastedImport} onApplied={() => { void client.invalidateQueries({ queryKey: ['base-code-groups'] }); reload(); }} />
    </main>
  );
}
