import React, { useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { changeLocale } from '../i18n';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../i18n/locale-resolver';
import { useGlobalization } from '../market/globalization-context';
import { InstallPrompt } from './InstallPrompt';
import { EngineUnreadBadge } from '../app/engine-screen';
import { editPathOf, workPathOf } from '../admin/mode/admin-mode';
import { NavTree, navLeaves, navTrail } from './NavTree';

export type ShellNavItem = {
  to: string;
  labelKey: string;
  label?: string;
  icon: string;
  end?: boolean;
  mobilePrimary?: boolean;
  /** F12: the menu node (a group has no address: `to` is ''), its items, and its place in the bottom bar. */
  id?: string;
  children?: ShellNavItem[];
  mobileSlot?: number;
  /** F12-5: shown but not opened (a screen not moved to the engine yet). */
  disabled?: boolean;
};

/** F10-7: the admin view switch, given only to those who may open the settings editors. */
export type ShellAdmin = { on: boolean; toggle: () => void };
type Props = { links: ShellNavItem[]; children: React.ReactNode; admin?: ShellAdmin };

const iconPaths: Record<string, React.ReactNode> = {
  lead: <><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></>,
  account: <><circle cx="12" cy="8" r="3"/><path d="M5 20c.5-4 3-6 7-6s6.5 2 7 6"/></>,
  activity: <><path d="M12 21s6-5.2 6-11a6 6 0 1 0-12 0c0 5.8 6 11 6 11z"/><circle cx="12" cy="10" r="2"/></>,
  report: <><path d="M6 3h9l3 3v15H6z"/><path d="M9 11h6M9 15h6M9 7h3"/></>,
  direct: <><path d="M4 12h12"/><path d="m12 8 4 4-4 4"/><path d="M20 5v14"/></>,
  opportunity: <><path d="M8 12a4 4 0 1 1 8 0c0 2-1.1 3-2 4H10c-.9-1-2-2-2-4z"/><path d="M10 19h4"/></>,
  pipeline: <><path d="M4 5h16l-5 6v5l-6 3v-8z"/></>,
  contract: <><path d="M7 3h10v18H7z"/><path d="M10 8h4M10 12h4M10 16h2"/></>,
  order: <><path d="M5 7h14l-1 12H6z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></>,
  fulfillment: <><path d="M3 7h12v10H3zM15 10h4l2 3v4h-6z"/><circle cx="7" cy="19" r="1.5"/><circle cx="18" cy="19" r="1.5"/></>,
  ledger: <><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h8"/></>,
  account360: <><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>,
  analytics: <><path d="M4 20V10h4v10M10 20V5h4v15M16 20v-7h4v7"/></>,
  ops: <><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></>
};

function NavIcon({ name }: { name: string }) {
  return <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name] ?? iconPaths.lead}</svg>;
}

function LocaleSelect({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  return (
    <label className={compact ? 'locale-select compact' : 'locale-select'}>
      {!compact && <span>{t('app.language')}</span>}
      <select aria-label={t('app.language')} value={i18n.language} onChange={e => void changeLocale(e.target.value as SupportedLocale)}>
        {SUPPORTED_LOCALES.map(locale => <option key={locale} value={locale}>{t(`locale.${locale}`)}</option>)}
      </select>
    </label>
  );
}

function OnlineState() {
  const { t } = useTranslation();
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  React.useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return <span className={`connectivity ${online ? 'online' : 'offline'}`}><i />{online ? t('app.online') : t('app.offline')}</span>;
}

export function AdminActions({ admin, pathname }: { admin: ShellAdmin; pathname: string }) {
  const { t } = useTranslation();
  const edit = editPathOf(pathname), work = workPathOf(pathname);
  return <>
    {edit && <Link className="admin-shortcut" to={edit} data-admin-edit>{t('app.editScreen')}</Link>}
    {work && <Link className="admin-shortcut" to={work} data-admin-back>{t('app.backToWork')}</Link>}
    <button type="button" className="admin-switch" aria-pressed={admin.on} onClick={admin.toggle} data-admin-switch>{t(admin.on ? 'app.workView' : 'app.adminView')}</button>
  </>;
}

export function AppShell({ links, children, admin }: Props) {
  const { t } = useTranslation();
  const { globalization } = useGlobalization();
  const location = useLocation();
  const [mobileMenu, setMobileMenu] = useState(false);

  const leaves = useMemo(() => navLeaves(links), [links]);
  const trail = useMemo(() => navTrail(links, location.pathname), [links, location.pathname]);
  const current = useMemo(() => {
    const exact = leaves.find(x => x.to === location.pathname);
    if (exact) return exact;
    const prefix = leaves.filter(x => x.to !== '/' && location.pathname.startsWith(x.to)).sort((a,b) => b.to.length - a.to.length)[0];
    // F10-7: in the admin view the menu holds only the editors, so a work page is titled as the admin view, not as the first editor.
    if (!prefix && admin?.on) return { to: location.pathname, labelKey: 'app.adminView', icon: 'ops' };
    return prefix ?? leaves[0];
  }, [leaves, location.pathname, admin?.on]);

  // F12-2: a menu from the settings gives the bar in slot order (at most five, checked when published).
  const mobilePrimary = leaves.filter(x => x.mobilePrimary).sort((a, b) => (a.mobileSlot ?? 0) - (b.mobileSlot ?? 0)).slice(0, 5);
  const inBar = (x: ShellNavItem) => mobilePrimary.some(p => p.to === x.to);
  const dropBar = (items: ShellNavItem[]): ShellNavItem[] => items.flatMap(i => {
    const children = dropBar(i.children ?? []);
    if (i.to && inBar(i)) return children;
    if (!i.to && !children.length) return [];
    return [{ ...i, ...(i.children ? { children } : {}) }];
  });
  const mobileMore = dropBar(links);
  const moreActive = mobileMenu || (!!current && !inBar(current) && navLeaves(mobileMore).some(x => x.to === current.to));
  const accountRoute = location.pathname.startsWith('/accounts');

  const navLink = (item: ShellNavItem, mobile = false) => item.disabled ? <span key={item.to} className="shell-nav-link disabled" aria-disabled="true"><NavIcon name={item.icon} /><span>{item.label ?? t(item.labelKey, { defaultValue: item.labelKey })}</span></span> : (
    <NavLink key={item.to} to={item.to} end={item.end} className={({isActive}) => `shell-nav-link${isActive ? ' active' : ''}${mobile ? ' mobile' : ''}`} onClick={() => setMobileMenu(false)}>
      <NavIcon name={item.icon} />
      <span>{item.label ?? t(item.labelKey, { defaultValue: item.labelKey })}</span>
    </NavLink>
  );
  const navList = (items: ShellNavItem[], mobile = false) => items.map(item => navLink(item, mobile));
  const groupLabel = (item: ShellNavItem) => item.label ?? t(item.labelKey, { defaultValue: item.labelKey });

  return (
    <div className={`app-shell${accountRoute ? ' account-route' : ''}${admin?.on ? ' admin-mode' : ''}`} data-admin-mode={admin?.on ? 'on' : undefined}>
      <aside className="sidebar" aria-label={t('app.primaryNavigation')}>
        <div className="brand-block">
          <div className="brand-mark">D</div>
          <div><strong>{t('app.name')}</strong><small>{t('app.workspace')}</small></div>
        </div>
        <div className="sidebar-section-label">{t(admin?.on ? 'app.adminWorkspace' : 'app.salesWorkspace')}</div>
        <nav className="sidebar-nav"><NavTree items={links} link={i => navLink(i)} groupLabel={groupLabel} /></nav>
        <div className="sidebar-footer">
          <div className="market-card">
            <span>{t('app.market')}</span>
            <strong>{globalization.countryCode} · {globalization.currencyCode}</strong>
            <small>{globalization.timezone}</small>
          </div>
          <LocaleSelect />
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-title">
            <span className="eyebrow">{t('app.workspace')}</span>
            <h1>{trail.length > 1 ? trail.map(i => i.label ?? t(i.labelKey, { defaultValue: i.labelKey })).join(' › ') : current ? current.label ?? t(current.labelKey) : t('app.name')}</h1>
          </div>
          <div className="topbar-actions">
            {admin && <AdminActions admin={admin} pathname={location.pathname} />}
            <OnlineState />
            <EngineUnreadBadge label={t('nav.engineNotifications')} />
            <InstallPrompt />
            <LocaleSelect compact />
            <div className="profile-chip" aria-label={t('app.profile')}><span>SR</span><div><strong>{t('app.salesRep')}</strong><small>{globalization.countryCode}</small></div></div>
          </div>
        </header>

        <main className="route-surface">{children}</main>
        <footer className="app-footer">{t('footer.globalization')}</footer>
      </div>

      <nav className="mobile-bottom-nav" aria-label={t('app.mobileNavigation')}>
        {navList(mobilePrimary, true)}
        <button type="button" className={`mobile-more-button${moreActive ? ' active' : ''}`} onClick={() => setMobileMenu(v => !v)} aria-expanded={mobileMenu}>
          <svg className="nav-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>
          <span>{t('nav.more')}</span>
        </button>
      </nav>

      {mobileMenu && <div className="mobile-drawer-backdrop" onClick={() => setMobileMenu(false)}>
        <section className="mobile-drawer" onClick={e => e.stopPropagation()} aria-label={t('nav.more')}>
          <div className="mobile-drawer-header"><div><strong>{t('app.name')}</strong><small>{globalization.countryCode} · {globalization.currencyCode}</small></div><button type="button" className="icon-button" onClick={() => setMobileMenu(false)} aria-label={t('app.close')}>×</button></div>
          <nav className="mobile-drawer-nav"><NavTree items={mobileMore} link={i => navLink(i)} groupLabel={groupLabel} flat /></nav>
          <div className="mobile-drawer-footer"><LocaleSelect /><InstallPrompt /></div>
        </section>
      </div>}
    </div>
  );
}
