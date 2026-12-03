// The admin menu tree (F12-5, docs/framework/design/F12-design.md §5): "Screens" opens to the engine objects and under each
// its input and detail screens, from the editor index (so an object appears as soon as it is in the settings). Screens that
// are not engine objects yet (contracts, orders, collections …: the menu's older addresses) are listed as not moved yet and
// cannot be opened in the editor.
import type { ShellNavItem } from '../../ui/AppShell';
import type { EditorIndex } from '../screen/screen-api';

export const SCREENS_LINK = '/engine-admin/screens';
type T = (key: string, options?: Record<string, unknown>) => string;

export function editorTree(editors: ShellNavItem[], index: EditorIndex | undefined, notMoved: { id: string; label: string }[], t: T): ShellNavItem[] {
  if (!index) return editors;
  const objects: ShellNavItem[] = index.objects.map(o => ({
    id: `screens-${o.object}`, to: '', labelKey: o.object, label: o.label, icon: 'ops',
    children: o.screens.map(s => ({ id: `screens-${o.object}-${s}`, to: `${SCREENS_LINK}/${o.object}/${s}`, labelKey: `adminTree.screen_${s}`,
      label: t(`adminTree.screen_${s}`, { defaultValue: s }), icon: 'ops', end: true })),
  }));
  const later: ShellNavItem[] = notMoved.length ? [{ id: 'screens-not-moved', to: '', labelKey: 'adminTree.notMoved', label: t('adminTree.notMoved'), icon: 'ops',
    children: notMoved.map(n => ({ id: `not-moved-${n.id}`, to: `#not-moved-${n.id}`, labelKey: n.id, label: n.label, icon: 'ops', disabled: true })) }] : [];
  return editors.map(e => (e.to === SCREENS_LINK ? { ...e, id: 'screens', end: true, children: [...objects, ...later] } : e));
}
