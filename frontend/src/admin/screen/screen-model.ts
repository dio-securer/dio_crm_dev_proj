// The screen editor's data (F6-2, docs/framework/design/F6-screen-editor.md): one screen file ({ screen, fields }) and small
// pure edits of its placement. Dragging and the move buttons call the same functions. Nothing here decides what is valid:
// the server allows only placement changes and runs the load checks before it stages (F6-1).
export interface Tab { id: string; labelKey: string; order: number }
export interface Section { id: string; tabId: string; titleKey: string; order: number; columns: number }
export interface ScreenField { key: string; sectionId: string; labelKey: string; order: number; visible: boolean; required: boolean; readOnly: boolean; [other: string]: unknown }
export interface ScreenEntry {
  screen: { entity: string; screenKey: string; tabs: Tab[]; sections: Section[] };
  fields: { entity: string; fields: ScreenField[]; extensionDefinitions: unknown[] };
}
export type Locale = 'ko-KR' | 'en-US';
export const LOCALES: readonly Locale[] = ['ko-KR', 'en-US'];
/** The title of a new section or tab in both languages. */
export type NewLabel = { key: string } & Record<Locale, string>;
export interface Draft { entry: ScreenEntry; newLabels: NewLabel[] }

const byOrder = <T extends { order: number }>(list: readonly T[]) => list.map((x, i) => ({ x, i })).sort((a, b) => a.x.order - b.x.order || a.i - b.i).map(e => e.x);
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));

export const startDraft = (entry: ScreenEntry): Draft => ({ entry: structuredClone(entry), newLabels: [] });
export const tabsOf = (d: Draft): Tab[] => byOrder(d.entry.screen.tabs);
export const sectionsOf = (d: Draft, tabId: string): Section[] => byOrder(d.entry.screen.sections.filter(s => s.tabId === tabId));
export const fieldsOf = (d: Draft, sectionId: string): ScreenField[] => byOrder(d.entry.fields.fields.filter(f => f.sectionId === sectionId));

function withScreen(d: Draft, change: Partial<ScreenEntry['screen']>, fields?: ScreenField[]): Draft {
  return { ...d, entry: { screen: { ...d.entry.screen, ...change }, fields: fields ? { ...d.entry.fields, fields } : d.entry.fields } };
}
/** `items` in their new order get order 0, 1, 2, ...; everything else is kept as it is. */
function renumber<T extends { order: number }>(all: T[], items: T[], same: (a: T, b: T) => boolean): T[] {
  return all.map(x => { const i = items.findIndex(y => same(x, y)); return i < 0 ? x : { ...items[i], order: i }; });
}

/** Puts the field at `toIndex` among the fields of `toSection` (both sections are numbered again from 0). */
export function moveField(d: Draft, key: string, toSection: string, toIndex: number): Draft {
  const field = d.entry.fields.fields.find(f => f.key === key);
  if (!field || !d.entry.screen.sections.some(s => s.id === toSection)) return d;
  const moved = { ...field, sectionId: toSection };
  const target = fieldsOf(d, toSection).filter(f => f.key !== key);
  target.splice(clamp(toIndex, target.length), 0, moved);
  const same = (a: ScreenField, b: ScreenField) => a.key === b.key;
  let fields = renumber(d.entry.fields.fields, target, same);
  if (field.sectionId !== toSection) fields = renumber(fields, fieldsOf({ ...d, entry: { ...d.entry, fields: { ...d.entry.fields, fields } } }, field.sectionId), same);
  return withScreen(d, {}, fields);
}

export function moveSection(d: Draft, id: string, toTab: string, toIndex: number): Draft {
  const section = d.entry.screen.sections.find(s => s.id === id);
  if (!section || !d.entry.screen.tabs.some(t => t.id === toTab)) return d;
  const target = sectionsOf(d, toTab).filter(s => s.id !== id);
  target.splice(clamp(toIndex, target.length), 0, { ...section, tabId: toTab });
  const same = (a: Section, b: Section) => a.id === b.id;
  let sections = renumber(d.entry.screen.sections, target, same);
  if (section.tabId !== toTab) sections = renumber(sections, byOrder(sections.filter(s => s.tabId === section.tabId)), same);
  return withScreen(d, { sections });
}

export function moveTab(d: Draft, id: string, toIndex: number): Draft {
  const tab = d.entry.screen.tabs.find(t => t.id === id);
  if (!tab) return d;
  const list = tabsOf(d).filter(t => t.id !== id);
  list.splice(clamp(toIndex, list.length), 0, tab);
  return withScreen(d, { tabs: renumber(d.entry.screen.tabs, list, (a, b) => a.id === b.id) });
}

export const setColumns = (d: Draft, id: string, columns: number): Draft =>
  withScreen(d, { sections: d.entry.screen.sections.map(s => (s.id === id ? { ...s, columns: Math.max(1, Math.min(3, Math.round(columns))) } : s)) });
export const setVisible = (d: Draft, key: string, visible: boolean): Draft =>
  withScreen(d, {}, d.entry.fields.fields.map(f => (f.key === key ? { ...f, visible } : f)));

/** The first `<prefix>_<n>` (n = 2, 3, ...) that no section or tab uses. */
export function freeId(d: Draft, prefix: 'section' | 'tab'): string {
  const used = new Set([...d.entry.screen.sections.map(s => s.id), ...d.entry.screen.tabs.map(t => t.id)]);
  let n = 2;
  while (used.has(`${prefix}_${n}`)) n++;
  return `${prefix}_${n}`;
}
const labelOf = (key: string, titles: Record<Locale, string>): NewLabel => ({ key, 'ko-KR': titles['ko-KR'].trim(), 'en-US': titles['en-US'].trim() });
export const titlesOk = (titles: Record<Locale, string>) => LOCALES.every(l => titles[l].trim().length > 0 && titles[l].trim().length <= 200);

/** A new empty section at the end of the tab, titled in both languages. Its title key is `<object>.section.<id>`. */
export function addSection(d: Draft, tabId: string, titles: Record<Locale, string>): Draft {
  if (!titlesOk(titles) || !d.entry.screen.tabs.some(t => t.id === tabId)) return d;
  const id = freeId(d, 'section'), titleKey = `${d.entry.screen.entity}.section.${id}`;
  const section: Section = { id, tabId, titleKey, order: sectionsOf(d, tabId).length, columns: 2 };
  return { ...withScreen(d, { sections: [...d.entry.screen.sections, section] }), newLabels: [...d.newLabels, labelOf(titleKey, titles)] };
}
export function addTab(d: Draft, titles: Record<Locale, string>): Draft {
  if (!titlesOk(titles)) return d;
  const id = freeId(d, 'tab'), labelKey = `${d.entry.screen.entity}.tab.${id}`;
  return { ...withScreen(d, { tabs: [...d.entry.screen.tabs, { id, labelKey, order: d.entry.screen.tabs.length }] }), newLabels: [...d.newLabels, labelOf(labelKey, titles)] };
}

const usedKeys = (d: Draft) => new Set([...d.entry.screen.tabs.map(t => t.labelKey), ...d.entry.screen.sections.map(s => s.titleKey)]);
const dropUnused = (d: Draft): Draft => { const used = usedKeys(d); return { ...d, newLabels: d.newLabels.filter(l => used.has(l.key)) }; };
/** Only an empty section can go (its fields would have no home); the order of the rest is numbered again. */
export function removeSection(d: Draft, id: string): Draft | undefined {
  const section = d.entry.screen.sections.find(s => s.id === id);
  if (!section || fieldsOf(d, id).length) return undefined;
  const rest = d.entry.screen.sections.filter(s => s.id !== id);
  return dropUnused(withScreen(d, { sections: renumber(rest, byOrder(rest.filter(s => s.tabId === section.tabId)), (a, b) => a.id === b.id) }));
}
/** Only an empty tab can go, and never the last one. */
export function removeTab(d: Draft, id: string): Draft | undefined {
  if (!d.entry.screen.tabs.some(t => t.id === id) || sectionsOf(d, id).length || d.entry.screen.tabs.length < 2) return undefined;
  const rest = d.entry.screen.tabs.filter(t => t.id !== id);
  return dropUnused(withScreen(d, { tabs: renumber(rest, byOrder(rest), (a, b) => a.id === b.id) }));
}

/** What differs from the published screen: field keys, section ids and tab ids (added, removed or changed). */
export function changes(published: ScreenEntry, d: Draft): { fields: string[]; sections: string[]; tabs: string[] } {
  const diff = <T>(a: T[], b: T[], id: (x: T) => string) => {
    const out = new Set<string>();
    const ka = new Map(a.map(x => [id(x), JSON.stringify(x)])), kb = new Map(b.map(x => [id(x), JSON.stringify(x)]));
    for (const [k, v] of kb) if (ka.get(k) !== v) out.add(k);
    for (const k of ka.keys()) if (!kb.has(k)) out.add(k);
    return [...out];
  };
  return {
    fields: diff(published.fields.fields, d.entry.fields.fields, f => f.key),
    sections: diff(published.screen.sections, d.entry.screen.sections, s => s.id),
    tabs: diff(published.screen.tabs, d.entry.screen.tabs, t => t.id),
  };
}
export const changeCount = (published: ScreenEntry, d: Draft) => { const c = changes(published, d); return c.fields.length + c.sections.length + c.tabs.length; };

/** Undo and redo over drafts, at most `limit` steps back. */
export interface History { past: Draft[]; present: Draft; future: Draft[] }
export const startHistory = (d: Draft): History => ({ past: [], present: d, future: [] });
export const pushHistory = (h: History, next: Draft, limit = 50): History =>
  next === h.present ? h : { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);
