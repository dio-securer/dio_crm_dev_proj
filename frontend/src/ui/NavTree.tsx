// The menu tree of the shell (F12-5, docs/framework/design/F12-design.md §5): a group is a button that folds and unfolds
// its items (aria-expanded); the group of the open page always shows; the folded groups are kept in the browser.
import React, { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { ShellNavItem } from './AppShell';
import './nav-tree.css';

export const NAV_FOLDED_KEY = 'crm.navFolded';

/** The items with an address, in tree order (groups left out). */
export function navLeaves(items: readonly ShellNavItem[]): ShellNavItem[] {
  return items.flatMap(i => [...(i.to ? [i] : []), ...navLeaves(i.children ?? [])]);
}

/** Does the item, or anything under it, hold this page? */
export function navHolds(item: ShellNavItem, pathname: string): boolean {
  const own = !!item.to && (item.to === pathname || (item.to !== '/' && pathname.startsWith(`${item.to}/`)));
  return own || (item.children ?? []).some(c => navHolds(c, pathname));
}

/** F12-5: the items from the top down to the deepest one holding the page (the title's trail); [] when none holds it. */
export function navTrail(items: readonly ShellNavItem[], pathname: string): ShellNavItem[] {
  for (const item of items) {
    if (!navHolds(item, pathname)) continue;
    const below = navTrail(item.children ?? [], pathname);
    return [item, ...below];
  }
  return [];
}

function storedFolded(): string[] {
  try { const v = JSON.parse(window.localStorage.getItem(NAV_FOLDED_KEY) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; }
}

export function useFoldedGroups(): { folded: (id: string) => boolean; toggle: (id: string) => void } {
  const [ids, setIds] = useState<string[]>(storedFolded);
  const toggle = useCallback((id: string) => setIds(prev => {
    const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
    try { window.localStorage.setItem(NAV_FOLDED_KEY, JSON.stringify(next)); } catch { /* kept for this page only */ }
    return next;
  }), []);
  return { folded: id => ids.includes(id), toggle };
}

type Props = { items: ShellNavItem[]; link: (item: ShellNavItem) => React.ReactNode; groupLabel: (item: ShellNavItem) => string; flat?: boolean };

/** `flat`: groups as plain headings (the mobile drawer), nothing folds. */
export function NavTree({ items, link, groupLabel, flat = false }: Props) {
  const { pathname } = useLocation();
  const { folded, toggle } = useFoldedGroups();
  const render = (list: ShellNavItem[], depth: number): React.ReactNode => list.map(item => {
    const children = item.children ?? [];
    const own = item.to ? link(item) : null;
    if (!children.length) return <React.Fragment key={item.id ?? item.to}>{own}</React.Fragment>;
    const id = item.id ?? item.to;
    const open = flat || navHolds(item, pathname) || !folded(id);
    const body = <div className="nav-group-items" data-depth={depth}>{render(children, depth + 1)}</div>;
    if (flat) return <div key={id} className="nav-group flat" role="group" aria-label={groupLabel(item)}><div className="nav-group-heading">{groupLabel(item)}</div>{own}{body}</div>;
    return (
      <div key={id} className="nav-group" data-nav-group={id}>
        <button type="button" className="nav-group-toggle" aria-expanded={open} onClick={() => toggle(id)}>
          <span>{groupLabel(item)}</span><i aria-hidden="true" className={open ? 'open' : ''} />
        </button>
        {open && <>{own}{body}</>}
      </div>
    );
  });
  return <>{render(items, 1)}</>;
}
