// "See as this role" (F12-4): pick a role and a company; the server answers the menu and the object access that role gets
// there from the published settings. Read only: nobody signs in as anybody.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MenuPreview, PreviewItem } from './menu-api';
import { companiesOf } from './menu-model';

const Items = ({ items }: { items: PreviewItem[] }) => <ul>{items.map(i => <li key={i.id}>{i.label}{i.mobile ? ` · ${i.mobile}` : ''}{i.children.length > 0 && <Items items={i.children} />}</li>)}</ul>;

export function MenuPreviewPanel({ roles, load }: { roles: string[]; load: (role: string, companyCode: string) => Promise<MenuPreview> }) {
  const { t } = useTranslation();
  const [role, setRole] = useState(roles[0] ?? ''), [company, setCompany] = useState('');
  const [shown, setShown] = useState<MenuPreview>(), [failed, setFailed] = useState(false);
  const picked = companiesOf(company), companyCode = picked?.length === 1 ? picked[0] : undefined;
  const run = () => { if (companyCode === undefined) return; setFailed(false); load(role, companyCode).then(setShown, () => setFailed(true)); };
  return (
    <section className="menu-preview" data-menu-preview aria-label={t('menuEditor.preview')}>
      <h3>{t('menuEditor.preview')}</h3>
      <p className="screen-editor-hint">{t('menuEditor.previewHint')}</p>
      <label>{t('menuEditor.role')} <select value={role} onChange={e => setRole(e.target.value)}>{roles.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
      <label>{t('menuEditor.company')} <input value={company} onChange={e => setCompany(e.target.value)} /></label>
      <button type="button" disabled={!role || companyCode === undefined} onClick={run}>{t('menuEditor.show')}</button>
      {failed && <p role="alert">{t('screenEditor.error', { code: '' })}</p>}
      {shown && <>
        <h4>{t('menuEditor.previewMenu')}</h4>
        {shown.menu ? <Items items={shown.menu.tree} /> : <p>{t('menuEditor.noMenu')}</p>}
        <h4>{t('menuEditor.previewAccess')}</h4>
        <table className="field-editor-table" data-preview-access>
          <thead><tr><th>{t('menuEditor.object')}</th>{(['read', 'create', 'edit', 'delete'] as const).map(a => <th key={a}>{t(`menuEditor.access_${a}`)}</th>)}</tr></thead>
          <tbody>{shown.objects.map(o => (
            <tr key={o.object} data-preview-object={o.object}><td>{o.label}{o.companyOff && <em> · {t('menuEditor.companyOff')}</em>}</td>
              {(['read', 'create', 'edit', 'delete'] as const).map(a => <td key={a}>{o[a] && !o.companyOff ? '✓' : ''}</td>)}</tr>))}
          </tbody>
        </table>
      </>}
    </section>
  );
}
