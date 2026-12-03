// The work menu from the published settings (F12-2, docs/framework/design/F12-design.md §2). The server narrows it by the
// person's company, roles and permissions and names it in the app's language; it is asked again when the language changes,
// so the names change at once. Settings without a menu (null), or no answer, keep the shell's own menu.
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../i18n/locale-resolver';
import { ENGINE_BASE, engineApi } from './engine-route';
import type { ShellNavItem } from '../ui/AppShell';

export interface EngineMenuItem { id: string; label: string; icon?: string; to?: string; object?: string; mobile?: number; children: EngineMenuItem[] }
export interface EngineMenu { tree: EngineMenuItem[]; mobile: EngineMenuItem[]; more: EngineMenuItem[] }

/** The menu query of a language (F12-6): the language is part of the key, so choosing another language asks the server again
 * and the menu names change without reloading the page. */
export function engineMenuQuery(language: string): { key: readonly [string, string]; url: string } {
  const locale = normalizeLocale(language) ?? DEFAULT_LOCALE;
  return { key: ['engine-menu', locale], url: engineApi.menu(locale) };
}

export function useEngineMenu(enabled: boolean, language: string): EngineMenu | undefined {
  const q = engineMenuQuery(language);
  const menu = useQuery<{ menu: EngineMenu | null }>({ queryKey: q.key, queryFn: () => apiGet(q.url), retry: false, enabled, staleTime: 60_000 });
  return enabled ? menu.data?.menu ?? undefined : undefined;
}

/**
 * The shell's links from the menu. An engine address is kept; an older screen's address only when the app's own rules
 * (market features, screen profiles) offer it now (`offered`), so the menu never opens a screen the app would refuse.
 * A group is kept only with a link under it. The bottom bar is the menu's (`mobilePrimary`, in slot order).
 */
export function shellLinksFromMenu(menu: EngineMenu, offered: readonly ShellNavItem[]): ShellNavItem[] {
  const legacy = new Map(offered.map(l => [l.to, l] as const));
  const slots = new Map(menu.mobile.map((m, i) => [m.id, i + 1] as const));
  const convert = (items: EngineMenuItem[]): ShellNavItem[] => items.flatMap((item): ShellNavItem[] => {
    const children = convert(item.children);
    if (!item.to) return children.length ? [{ id: item.id, to: '', labelKey: item.id, label: item.label, icon: item.icon ?? 'ops', children }] : [];
    const engine = item.to === ENGINE_BASE || item.to.startsWith(`${ENGINE_BASE}/`);
    const known = legacy.get(item.to);
    if (!engine && !known) return [];
    const slot = slots.get(item.id);
    return [{ id: item.id, to: item.to, labelKey: item.id, label: item.label, icon: item.icon ?? known?.icon ?? 'ops', end: known?.end ?? false,
      mobilePrimary: slot !== undefined, ...(slot !== undefined ? { mobileSlot: slot } : {}), ...(children.length ? { children } : {}) }];
  });
  return convert(menu.tree);
}
