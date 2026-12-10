// The admin view (F10-7, docs/framework/design/F10-lead.md §8): a switch for those who may open the settings editors
// (config.edit, as the editor index answers). In admin mode the menu holds only the editors; the work screens offer
// "edit this screen", and the screen editor offers the way back. The choice is kept in the browser. The server checks
// every editor route as before; this only changes what the menu shows.
import { useCallback, useEffect, useState } from 'react';
import './admin-mode.css';

export const ADMIN_MODE_KEY = 'crm.adminMode';
export const EDITOR_PREFIX = '/engine-admin/';

/** The editor links of the menu (F6-4, F7-4, F8-2, F11-4, F11-5, F12-3, F12-6): only for those the editor index answers. */
export const EDITOR_LINKS = [
  { to: '/engine-admin/screens', labelKey: 'nav.engineScreens', icon: 'ops', mobilePrimary: false, end: false },
  { to: '/engine-admin/workflow', labelKey: 'nav.engineWorkflows', icon: 'ops', mobilePrimary: false, end: true },
  { to: '/engine-admin/rules', labelKey: 'nav.engineRules', icon: 'ops', mobilePrimary: false, end: false },
  { to: '/engine-admin/fields', labelKey: 'nav.engineFields', icon: 'ops', mobilePrimary: false, end: false },
  { to: '/engine-admin/codes', labelKey: 'nav.engineCodes', icon: 'ops', mobilePrimary: false, end: false },
  { to: '/engine-admin/base-codes', labelKey: 'nav.engineBaseCodes', icon: 'ops', mobilePrimary: false, end: false },
  { to: '/engine-admin/menu', labelKey: 'nav.engineMenu', icon: 'ops', mobilePrimary: false, end: true },
  { to: '/engine-admin/terms', labelKey: 'nav.engineTerms', icon: 'ops', mobilePrimary: false, end: true },
  { to: '/engine-admin/versions', labelKey: 'nav.engineVersions', icon: 'ops', mobilePrimary: false, end: true },
];

/** The menu: the work links, or in admin mode the editors only. Someone who may not edit never sees the editors. */
export function menuLinks<T extends { to: string }>(work: T[], editors: T[], mayEdit: boolean, adminMode: boolean): T[] {
  if (!mayEdit) return work;
  return adminMode ? editors : work;
}

const OBJECT = /^[a-z][a-z0-9_]{0,39}$/;

/** "Edit this screen": the screen editor of the engine object a work screen shows: its input screen on /new (F12-5), else its
 * detail screen; or undefined. */
export function editPathOf(pathname: string): string | undefined {
  const m = /^\/engine\/([^/]+)(\/new(?:\/|$))?/.exec(pathname);
  return m && OBJECT.test(m[1]) ? `${EDITOR_PREFIX}screens/${m[1]}/${m[2] ? 'create' : 'detail'}` : undefined;
}

/** "Back to the work screen": the list of the object an editor is open on, or undefined. */
export function workPathOf(pathname: string): string | undefined {
  const m = /^\/engine-admin\/(?:screens|workflow|rules|fields)\/([^/]+)(?:\/|$)/.exec(pathname);
  return m && OBJECT.test(m[1]) ? `/engine/${m[1]}` : undefined;
}

function stored(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(ADMIN_MODE_KEY) === '1'; } catch { return false; }
}

/** The admin mode switch, kept in the browser (off by default, and always off for someone who may not edit). */
export function useAdminMode(mayEdit: boolean): { on: boolean; toggle: () => void } {
  const [on, setOn] = useState(stored);
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (e.key === ADMIN_MODE_KEY) setOn(e.newValue === '1'); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const toggle = useCallback(() => setOn(v => {
    const next = !v;
    try { window.localStorage.setItem(ADMIN_MODE_KEY, next ? '1' : '0'); } catch { /* the choice lasts for this page only */ }
    return next;
  }), []);
  return { on: mayEdit && on, toggle };
}
