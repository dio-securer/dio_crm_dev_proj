// F12-2, F12-5: the work menu from the published settings in the shell: engine and offered older addresses only, groups
// kept with an item, the bottom bar in slot order, and the tree that folds (open by default, the open page's group shown).
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { engineMenuQuery, shellLinksFromMenu, type EngineMenu } from './engine-menu';
import { NavTree, navHolds, navLeaves } from '../ui/NavTree';
import type { ShellNavItem } from '../ui/AppShell';

const item = (id: string, extra: Partial<EngineMenu['tree'][number]> = {}) => ({ id, label: `L-${id}`, children: [], ...extra });
const menu: EngineMenu = {
  tree: [
    item('sales', { children: [item('lead', { to: '/engine/lead', icon: 'lead', mobile: 1 }), item('contact', { to: '/engine/contact' }), item('pipeline', { to: '/pipeline' })] }),
    item('deals', { children: [item('order', { to: '/orders', mobile: 2 }), item('gone', { to: '/not-offered' })] }),
    item('empty', { children: [item('x', { to: '/also-not-offered' })] }),
  ],
  mobile: [item('lead', { to: '/engine/lead', mobile: 1 }), item('order', { to: '/orders', mobile: 2 })],
  more: [],
};
const offered: ShellNavItem[] = [{ to: '/orders', labelKey: 'nav.order', icon: 'order' }, { to: '/pipeline', labelKey: 'nav.pipeline', icon: 'pipeline' }];

describe('the work menu from the settings', () => {
  it('keeps engine addresses and offered older ones; drops a group left empty; marks the bar in slot order', () => {
    const links = shellLinksFromMenu(menu, offered);
    expect(links.map(l => l.id)).toEqual(['sales', 'deals']);
    expect(navLeaves(links).map(l => l.to)).toEqual(['/engine/lead', '/engine/contact', '/pipeline', '/orders']);
    expect(navLeaves(links).filter(l => l.mobilePrimary).map(l => [l.to, l.mobileSlot])).toEqual([['/engine/lead', 1], ['/orders', 2]]);
    expect(navLeaves(links)[0]).toMatchObject({ label: 'L-lead', icon: 'lead' });
    expect(navLeaves(links)[3].icon).toBe('order');
  });

  it('a group holds the page of any item under it', () => {
    const [sales] = shellLinksFromMenu(menu, offered);
    expect(navHolds(sales, '/engine/contact/12')).toBe(true);
    expect(navHolds(sales, '/orders')).toBe(false);
  });

  it('the tree: a group is a button with aria-expanded, open by default; the drawer shows plain headings', () => {
    const links = shellLinksFromMenu(menu, offered);
    const draw = (flat: boolean) => renderToStaticMarkup(<MemoryRouter initialEntries={['/orders']}>
      <NavTree items={links} link={i => <a key={i.to} href={i.to}>{i.label}</a>} groupLabel={i => i.label ?? ''} flat={flat} /></MemoryRouter>);
    const tree = draw(false);
    expect(tree).toMatch(/<button type="button" class="nav-group-toggle" aria-expanded="true"><span>L-sales<\/span>/);
    expect(tree).toContain('href="/engine/contact"');
    const drawer = draw(true);
    expect(drawer).not.toContain('<button');
    expect(drawer).toMatch(/role="group" aria-label="L-deals"><div class="nav-group-heading">L-deals<\/div>/);
  });

  it('another language is another query: the menu is asked again in that language (F12-6)', () => {
    const ko = engineMenuQuery('ko'), en = engineMenuQuery('en-US');
    expect(ko.key).not.toEqual(en.key);
    expect(ko.url).toContain('locale=ko-KR');
    expect(en.url).toContain('locale=en-US');
  });
});
