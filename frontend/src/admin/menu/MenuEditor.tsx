// The menu editor (F12-3): the menu as a tree table (names in both languages, parent, order, bottom bar slot, companies, in
// use), a row to add a node, what keeps the draft from being staged, and the stage panel shared with the other editors.
// Nodes are never deleted: they are turned off. The server applies the change list and checks it again.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StagePanel } from '../screen/StagePanel';
import type { StageActions } from '../screen/StagePanel';
import { LOCALES } from '../fields/field-model';
import { draftOf, menuChangesOf, menuProblemsOf, treeOrder } from './menu-model';
import type { DraftNode, MenuChange, MenuIndex } from './menu-model';
import { MenuNewRow } from './MenuNewRow';
import { MenuPreviewPanel } from './MenuPreviewPanel';
import type { MenuPreview } from './menu-api';
import '../screen/screen-editor.css';
import '../fields/field-editor.css';
import './menu-editor.css';

export interface MenuEditorProps {
  model: MenuIndex;
  actions: Omit<StageActions, 'stage'> & { stage: (changes: MenuChange[], note: string) => ReturnType<StageActions['stage']> };
  preview: (role: string, companyCode: string) => Promise<MenuPreview>;
  reload: () => void;
}

export function MenuEditor({ model, actions, preview, reload }: MenuEditorProps) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState<DraftNode[]>(() => draftOf(model.nodes));
  const changes = menuChangesOf(model.nodes, draft);
  const problems = changes.length ? menuProblemsOf(draft) : [];
  const changed = changes.length > 0;
  const put = (id: string, patch: Partial<DraftNode>) => setDraft(d => d.map(n => (n.id === id ? { ...n, ...patch } : n)));
  const groups = draft.filter(n => !n.object && !n.route);
  const objectName = (key: string) => model.objects.find(o => o.key === key)?.label[i18n.language] ?? key;

  useEffect(() => {
    if (!changed) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  return (
    <section className="screen-editor menu-editor" data-menu-editor>
      <header className="screen-editor-head">
        <div>
          <h2>{t('menuEditor.title')}</h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: model.publishedVersionId })}</p>
        </div>
        <span role="status" data-menu-changed={changed}>{changed ? t('codeEditor.changed') : t('screenEditor.noChanges')}</span>
      </header>
      <p className="screen-editor-hint">{t('menuEditor.hint')}</p>
      <div className="screen-editor-layout">
        <div className="menu-editor-table-wrap">
          <table className="field-editor-table" data-menu-table>
            <thead><tr>
              {LOCALES.map(l => <th key={l}>{t(`fieldEditor.label_${l}`)}</th>)}
              <th>{t('menuEditor.target')}</th><th>{t('menuEditor.parent')}</th><th>{t('menuEditor.order')}</th>
              <th>{t('menuEditor.mobile')}</th><th>{t('menuEditor.companies')}</th><th>{t('fieldEditor.optionActive')}</th>
            </tr></thead>
            <tbody>{treeOrder(draft).map(({ node: n, depth }) => (
              <tr key={n.id} data-menu-node={n.id} data-depth={depth} className={n.active ? '' : 'menu-off'}>
                {LOCALES.map((l, i) => (
                  <td key={l} className={i === 0 ? `menu-depth-${depth}` : undefined}>
                    <input aria-label={`${n.id} ${t(`fieldEditor.label_${l}`)}`} value={n.labels[l] ?? ''} maxLength={100}
                      onChange={e => put(n.id, { labels: { ...n.labels, [l]: e.target.value } })} />
                  </td>))}
                <td><code>{n.object ? `${t('menuEditor.object')}: ${objectName(n.object)}` : n.route ?? t('menuEditor.group')}</code></td>
                <td>
                  <select aria-label={`${n.id} ${t('menuEditor.parent')}`} value={n.parentId ?? ''} onChange={e => put(n.id, { parentId: e.target.value || null })}>
                    <option value="">{t('menuEditor.top')}</option>
                    {groups.filter(g => g.id !== n.id).map(g => <option key={g.id} value={g.id}>{g.labels[i18n.language] || g.id}</option>)}
                  </select>
                </td>
                <td><input type="number" aria-label={`${n.id} ${t('menuEditor.order')}`} value={n.order} onChange={e => put(n.id, { order: Number(e.target.value) || 0 })} /></td>
                <td>{(n.object || n.route) && (
                  <select aria-label={`${n.id} ${t('menuEditor.mobile')}`} value={n.mobile ?? ''} onChange={e => put(n.id, { mobile: e.target.value ? Number(e.target.value) : undefined })}>
                    <option value="">{t('menuEditor.more')}</option>
                    {Array.from({ length: model.mobileSlots }, (_, i) => i + 1).map(s => <option key={s} value={s}>{s}</option>)}
                  </select>)}
                </td>
                <td><input aria-label={`${n.id} ${t('menuEditor.companies')}`} placeholder={t('menuEditor.allCompanies')} value={n.companies} onChange={e => put(n.id, { companies: e.target.value })} /></td>
                <td><input type="checkbox" aria-label={`${n.id} ${t('fieldEditor.optionActive')}`} checked={n.active} onChange={e => put(n.id, { active: e.target.checked })} /></td>
              </tr>))}
            </tbody>
          </table>
          <MenuNewRow objects={model.objects} groups={groups} taken={draft.map(d => d.id)} onAdd={node => setDraft(d => [...d, node])} />
        </div>
        <aside className="screen-editor-preview" aria-label={t('fieldEditor.changes')} data-menu-changes>
          {problems.length > 0 && <ul className="screen-editor-issues" data-menu-problems>{problems.map(p => <li key={p}>{t(`menuEditor.problem_${p}`)}</li>)}</ul>}
          <StagePanel canPublish={model.canPublish} changeCount={changed && !problems.length ? changes.length : 0} onProblems={() => undefined} onPublished={reload}
            actions={{ ...actions, stage: note => actions.stage(changes, note) }} />
          <MenuPreviewPanel roles={model.roles} load={preview} />
        </aside>
      </div>
    </section>
  );
}
