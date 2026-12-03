// Whether the signed-in user may open the settings editors (config.edit): the editor index answers only them (F6-4).
// The menu shows the two editor items only then; the server checks again on every editor route.
import { useQuery } from '@tanstack/react-query';
import { normalizeLocale, DEFAULT_LOCALE } from '../../i18n/locale-resolver';
import { readIndex } from './screen-api';
import type { EditorIndex } from './screen-api';

function useIndex(enabled: boolean, language: string) {
  const locale = normalizeLocale(language) ?? DEFAULT_LOCALE;
  return useQuery({ queryKey: ['editor-index', locale], queryFn: () => readIndex(locale), retry: false, enabled, staleTime: 5 * 60_000 });
}

export function useEditorAccess(enabled: boolean, language: string): boolean {
  const index = useIndex(enabled, language);
  return enabled && index.isSuccess;
}

/** F12-5: the editor index itself (objects and their screens), for the admin menu tree; undefined for someone who may not edit. */
export function useEditorIndex(enabled: boolean, language: string): EditorIndex | undefined {
  const index = useIndex(enabled, language);
  return enabled ? index.data : undefined;
}
