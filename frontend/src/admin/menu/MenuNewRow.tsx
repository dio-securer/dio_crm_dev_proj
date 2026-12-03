// A new menu node (F12-3): a group, an engine object or a fixed address, under a group or at the top, named in both languages.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCALES } from '../fields/field-model';
import { MENU_ID } from './menu-model';
import type { DraftNode } from './menu-model';

type Kind = 'group' | 'object' | 'route';
interface Props { objects: { key: string; label: Record<string, string> }[]; groups: DraftNode[]; taken: string[]; onAdd: (node: DraftNode) => void }

export function MenuNewRow({ objects, groups, taken, onAdd }: Props) {
  const { t, i18n } = useTranslation();
  const [id, setId] = useState(''), [kind, setKind] = useState<Kind>('object'), [object, setObject] = useState(objects[0]?.key ?? '');
  const [route, setRoute] = useState('/'), [parentId, setParentId] = useState(''), [labels, setLabels] = useState<Record<string, string>>({});
  const ok = MENU_ID.test(id) && !taken.includes(id) && LOCALES.every(l => (labels[l] ?? '').trim());
  const add = () => {
    onAdd({ id, parentId: parentId || null, labelKey: `menu.${id}`, order: 100, active: true, labels, companies: '', added: true,
      ...(kind === 'object' ? { object } : {}), ...(kind === 'route' ? { route } : {}) });
    setId(''); setLabels({});
  };
  return (
    <fieldset className="menu-editor-new" data-menu-new>
      <legend>{t('menuEditor.add')}</legend>
      <label>{t('menuEditor.id')} <input value={id} onChange={e => setId(e.target.value.trim())} placeholder="my_menu" /></label>
      <label>{t('menuEditor.kind')} <select value={kind} onChange={e => setKind(e.target.value as Kind)}>
        {(['object', 'route', 'group'] as const).map(k => <option key={k} value={k}>{t(`menuEditor.kind_${k}`)}</option>)}
      </select></label>
      {kind === 'object' && <label>{t('menuEditor.object')} <select value={object} onChange={e => setObject(e.target.value)}>
        {objects.map(o => <option key={o.key} value={o.key}>{o.label[i18n.language] ?? o.key}</option>)}
      </select></label>}
      {kind === 'route' && <label>{t('menuEditor.route')} <input value={route} onChange={e => setRoute(e.target.value)} /></label>}
      <label>{t('menuEditor.parent')} <select value={parentId} onChange={e => setParentId(e.target.value)}>
        <option value="">{t('menuEditor.top')}</option>
        {groups.map(g => <option key={g.id} value={g.id}>{g.labels[i18n.language] || g.id}</option>)}
      </select></label>
      {LOCALES.map(l => <label key={l}>{t(`fieldEditor.label_${l}`)} <input value={labels[l] ?? ''} maxLength={100} onChange={e => setLabels(v => ({ ...v, [l]: e.target.value }))} /></label>)}
      <button type="button" disabled={!ok} onClick={add}>{t('menuEditor.addButton')}</button>
    </fieldset>
  );
}
