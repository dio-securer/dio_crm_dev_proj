// Whether the signed-in user may open the settings editors (config.edit): the editor index answers only them (F6-4).
// The menu shows the two editor items only then; the server checks again on every editor route.
import { useQuery } from '@tanstack/react-query';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { readIndex } from './screen-api';

export function useEditorAccess(enabled: boolean, language: string): boolean {
  const locale = normalizeLocale(language) ?? DEFAULT_LOCALE;
  const index = useQuery({ queryKey: ['editor-index', locale], queryFn: () => readIndex(locale), retry: false, enabled, staleTime: 5 * 60_000 });
  return enabled && index.isSuccess;
}
