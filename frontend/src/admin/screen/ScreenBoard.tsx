// The screen editor's board (F6-3): the tabs, the sections of the chosen tab and their fields. Everything can be dragged
// (the browser's own drag and drop) or moved with the buttons beside it; both call the same pure edits (screen-model.ts).
// Required and read-only are shown with a lock: the editor never changes them (the server refuses it too).
import { DragEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fieldsOf, moveField, moveSection, moveTab, removeSection, removeTab, sectionsOf, setColumns, setVisible, tabsOf } from './screen-model';
import type { Draft, ScreenField, Section } from './screen-model';
import { fieldLabel, titleOf } from './preview-model';
import type { ScreenEditorModel } from './screen-api';

type Dragged = { kind: 'field' | 'section' | 'tab'; id: string } | undefined;
export interface ScreenBoardProps {
  model: ScreenEditorModel; draft: Draft; changed: { fields: string[]; sections: string[]; tabs: string[] };
  /** Problems by path prefix (`fields/fields[key]`, `screen/sections[id]`), shown next to the item. */
  problemsAt: (path: string) => string[];
  activeTab: string; setActiveTab: (id: string) => void; edit: (next: Draft | undefined) => void; disabled: boolean;
}

export function ScreenBoard({ model, draft, changed, problemsAt, activeTab, setActiveTab, edit, disabled }: ScreenBoardProps) {
  const { t } = useTranslation();
  const [dragged, setDragged] = useState<Dragged>();
  const [over, setOver] = useState('');
  const tabs = tabsOf(draft), tab = tabs.find(x => x.id === activeTab) ?? tabs[0];
  const allSections = tabs.flatMap(x => sectionsOf(draft, x.id));
  const tabTitle = (id: string, key: string) => titleOf(model, draft, key, id, 'tab');
  const sectionTitle = (s: Section) => titleOf(model, draft, s.titleKey, s.id, 'section');
  const start = (kind: 'field' | 'section' | 'tab', id: string) => (e: DragEvent) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); setDragged({ kind, id }); };
  const end = () => { setDragged(undefined); setOver(''); };
  /** A drop target for one kind of dragged item: shows the line while over, runs `drop` with the dragged id. */
  const target = (kinds: string[], spot: string, drop: (id: string, kind: string) => Draft | undefined) => ({
    onDragOver: (e: DragEvent) => { if (!disabled && dragged && kinds.includes(dragged.kind)) { e.preventDefault(); e.stopPropagation(); setOver(spot); } },
    onDragLeave: () => setOver(o => (o === spot ? '' : o)),
    onDrop: (e: DragEvent) => { if (!dragged || !kinds.includes(dragged.kind)) return; e.preventDefault(); e.stopPropagation(); edit(drop(dragged.id, dragged.kind)); end(); },
    'data-drop-over': over === spot ? 'true' : undefined,
  });
  const notes = (path: string) => { const list = problemsAt(path); return list.length ? <ul className="screen-editor-problems">{list.map((p, i) => <li key={i}>{p}</li>)}</ul> : null; };
  if (!tab) return <p role="alert">{t('screenEditor.noTabs')}</p>;

  const fieldRow = (s: Section, f: ScreenField, i: number, count: number) => (
    <li key={f.key} className="screen-editor-field" data-field={f.key} data-hidden={f.visible ? undefined : 'true'} data-changed={changed.fields.includes(f.key) ? 'true' : undefined}
      draggable={!disabled} onDragStart={start('field', f.key)} onDragEnd={end}
      {...target(['field'], `field:${f.key}`, id => moveField(draft, id, s.id, i))}>
      <span className="screen-editor-grip" aria-hidden="true">⋮⋮</span>
      <span className="screen-editor-name">{fieldLabel(model, f.key)}</span>
      {f.required && <span className="screen-editor-lock" title={t('screenEditor.lockedHint')}>{t('screenEditor.required')}</span>}
      {f.readOnly && <span className="screen-editor-lock" title={t('screenEditor.lockedHint')}>{t('screenEditor.readOnly')}</span>}
      <span className="screen-editor-tools">
        <label><input type="checkbox" disabled={disabled} checked={f.visible} onChange={e => edit(setVisible(draft, f.key, e.target.checked))} /> {t('screenEditor.visible')}</label>
        <button type="button" disabled={disabled || i === 0} aria-label={`${fieldLabel(model, f.key)} ${t('screenEditor.up')}`} onClick={() => edit(moveField(draft, f.key, s.id, i - 1))}>↑</button>
        <button type="button" disabled={disabled || i === count - 1} aria-label={`${fieldLabel(model, f.key)} ${t('screenEditor.down')}`} onClick={() => edit(moveField(draft, f.key, s.id, i + 1))}>↓</button>
        <select aria-label={`${fieldLabel(model, f.key)} ${t('screenEditor.moveTo')}`} disabled={disabled} value={s.id} onChange={e => edit(moveField(draft, f.key, e.target.value, Number.MAX_SAFE_INTEGER))}>
          {allSections.map(x => <option key={x.id} value={x.id}>{tabTitle(x.tabId, tabs.find(y => y.id === x.tabId)?.labelKey ?? x.tabId)} / {sectionTitle(x)}</option>)}
        </select>
      </span>
      {notes(`fields/fields[${f.key}]`)}
    </li>
  );

  const sections = sectionsOf(draft, tab.id);
  return (
    <div className="screen-editor-board" data-screen-editor="board">
      <div className="screen-editor-tabs" role="tablist">
        {tabs.map((x, i) => (
          <span key={x.id} className="screen-editor-tab" data-tab={x.id} data-changed={changed.tabs.includes(x.id) ? 'true' : undefined}
            draggable={!disabled} onDragStart={start('tab', x.id)} onDragEnd={end}
            {...target(['tab', 'section'], `tab:${x.id}`, (id, kind) => (kind === 'tab' ? moveTab(draft, id, i) : moveSection(draft, id, x.id, Number.MAX_SAFE_INTEGER)))}>
            <button type="button" role="tab" aria-selected={x.id === tab.id} onClick={() => setActiveTab(x.id)}>{tabTitle(x.id, x.labelKey)}</button>
            <button type="button" disabled={disabled || i === 0} aria-label={`${tabTitle(x.id, x.labelKey)} ${t('screenEditor.left')}`} onClick={() => edit(moveTab(draft, x.id, i - 1))}>←</button>
            <button type="button" disabled={disabled || i === tabs.length - 1} aria-label={`${tabTitle(x.id, x.labelKey)} ${t('screenEditor.right')}`} onClick={() => edit(moveTab(draft, x.id, i + 1))}>→</button>
            <button type="button" disabled={disabled || !removeTab(draft, x.id)} aria-label={`${tabTitle(x.id, x.labelKey)} ${t('screenEditor.remove')}`} title={t('screenEditor.removeTabHint')} onClick={() => edit(removeTab(draft, x.id))}>×</button>
          </span>
        ))}
      </div>
      {notes(`screen/tabs[${tab.id}]`)}
      {sections.length === 0 && <p className="screen-editor-empty">{t('screenEditor.emptyTab')}</p>}
      {sections.map((s, i) => {
        const fields = fieldsOf(draft, s.id);
        return (
          <section key={s.id} className="screen-editor-section" data-section={s.id} data-changed={changed.sections.includes(s.id) ? 'true' : undefined}>
            <header draggable={!disabled} onDragStart={start('section', s.id)} onDragEnd={end} {...target(['section'], `section:${s.id}`, id => moveSection(draft, id, tab.id, i))}>
              <span className="screen-editor-grip" aria-hidden="true">⋮⋮</span>
              <h3>{sectionTitle(s)}</h3>
              <span className="screen-editor-tools">
                <label>{t('screenEditor.columns')} <select disabled={disabled} value={s.columns} onChange={e => edit(setColumns(draft, s.id, Number(e.target.value)))}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
                <button type="button" disabled={disabled || i === 0} aria-label={`${sectionTitle(s)} ${t('screenEditor.up')}`} onClick={() => edit(moveSection(draft, s.id, tab.id, i - 1))}>↑</button>
                <button type="button" disabled={disabled || i === sections.length - 1} aria-label={`${sectionTitle(s)} ${t('screenEditor.down')}`} onClick={() => edit(moveSection(draft, s.id, tab.id, i + 1))}>↓</button>
                <select aria-label={`${sectionTitle(s)} ${t('screenEditor.moveTo')}`} disabled={disabled} value={tab.id} onChange={e => edit(moveSection(draft, s.id, e.target.value, Number.MAX_SAFE_INTEGER))}>
                  {tabs.map(x => <option key={x.id} value={x.id}>{tabTitle(x.id, x.labelKey)}</option>)}
                </select>
                <button type="button" disabled={disabled || fields.length > 0} title={t('screenEditor.removeSectionHint')} onClick={() => edit(removeSection(draft, s.id))}>{t('screenEditor.remove')}</button>
              </span>
            </header>
            {notes(`screen/sections[${s.id}]`)}
            <ol className="screen-editor-fields" data-columns={s.columns}>
              {fields.map((f, j) => fieldRow(s, f, j, fields.length))}
              <li className="screen-editor-drop" {...target(['field'], `end:${s.id}`, id => moveField(draft, id, s.id, Number.MAX_SAFE_INTEGER))}>{t('screenEditor.dropHere')}</li>
            </ol>
          </section>
        );
      })}
    </div>
  );
}
