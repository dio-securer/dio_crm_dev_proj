// F6-2: the screen editor's pure placement edits. Dragging and the move buttons call these same functions.
import { describe, expect, it } from 'vitest';
import {
  addSection, addTab, changeCount, changes, fieldsOf, freeId, moveField, moveSection, moveTab, pushHistory, redo, removeSection, removeTab,
  sectionsOf, setColumns, setVisible, startDraft, startHistory, tabsOf, undo,
} from './screen-model';
import type { ScreenEntry, ScreenField } from './screen-model';

const f = (key: string, sectionId: string, order: number, extra: Partial<ScreenField> = {}): ScreenField =>
  ({ key, sectionId, order, labelKey: `lead.field.${key}`, visible: true, required: false, readOnly: false, ...extra });
const entry: ScreenEntry = {
  screen: { entity: 'lead', screenKey: 'detail',
    tabs: [{ id: 'basic', labelKey: 'lead.tab.basic', order: 0 }, { id: 'keyman', labelKey: 'lead.tab.keyman', order: 1 }],
    sections: [{ id: 'info', tabId: 'basic', titleKey: 'lead.section.info', order: 0, columns: 2 }, { id: 'region', tabId: 'basic', titleKey: 'lead.section.region', order: 1, columns: 2 },
      { id: 'keyman', tabId: 'keyman', titleKey: 'lead.section.keyman', order: 0, columns: 2 }] },
  fields: { entity: 'lead', extensionDefinitions: [], fields: [f('name', 'info', 0, { required: true }), f('phone', 'info', 1), f('mail', 'info', 2, { readOnly: true }), f('sido', 'region', 0), f('addr', 'region', 1), f('km', 'keyman', 0)] },
};
const keys = (list: { key?: string; id?: string; order: number }[]) => list.map(x => `${x.key ?? x.id}:${x.order}`);
const titles = { 'ko-KR': ' Ko ', 'en-US': 'En' };

describe('screen editor model (F6-2)', () => {
  it('starts from a copy of the published screen', () => {
    const d = startDraft(entry);
    expect(d.entry).toEqual(entry);
    expect(d.entry).not.toBe(entry);
    expect(d.newLabels).toEqual([]);
    expect(tabsOf(d).map(t => t.id)).toEqual(['basic', 'keyman']);
    expect(sectionsOf(d, 'basic').map(s => s.id)).toEqual(['info', 'region']);
  });

  it('moves a field inside its section and numbers the section again from 0', () => {
    const d = moveField(startDraft(entry), 'mail', 'info', 0);
    expect(keys(fieldsOf(d, 'info'))).toEqual(['mail:0', 'name:1', 'phone:2']);
    expect(keys(fieldsOf(moveField(d, 'mail', 'info', 99), 'info'))).toEqual(['name:0', 'phone:1', 'mail:2']);
    expect(keys(fieldsOf(moveField(d, 'mail', 'info', -5), 'info'))).toEqual(['mail:0', 'name:1', 'phone:2']);
  });

  it('moves a field to another section; both sections are numbered again; nothing else on the field changes', () => {
    const d = moveField(startDraft(entry), 'phone', 'region', 1);
    expect(keys(fieldsOf(d, 'info'))).toEqual(['name:0', 'mail:1']);
    expect(keys(fieldsOf(d, 'region'))).toEqual(['sido:0', 'phone:1', 'addr:2']);
    const phone = d.entry.fields.fields.find(x => x.key === 'phone')!;
    expect({ ...phone, sectionId: 'info', order: 1 }).toEqual(entry.fields.fields[1]);
    expect(moveField(d, 'nope', 'region', 0)).toBe(d);
    expect(moveField(d, 'phone', 'nope', 0)).toBe(d);
  });

  it('never changes required, read-only or the label of a field, whatever is edited', () => {
    let d = startDraft(entry);
    d = moveField(d, 'name', 'keyman', 0); d = moveField(d, 'mail', 'region', 0); d = setVisible(d, 'mail', false); d = setColumns(d, 'region', 1);
    d = moveSection(d, 'region', 'keyman', 0); d = moveTab(d, 'keyman', 0);
    for (const x of d.entry.fields.fields) {
      const old = entry.fields.fields.find(o => o.key === x.key)!;
      expect([x.required, x.readOnly, x.labelKey]).toEqual([old.required, old.readOnly, old.labelKey]);
    }
    expect(d.entry.fields.fields.map(x => x.key).sort()).toEqual(entry.fields.fields.map(x => x.key).sort());
  });

  it('moves sections between tabs and tabs in order', () => {
    const d = moveSection(startDraft(entry), 'region', 'keyman', 0);
    expect(keys(sectionsOf(d, 'keyman'))).toEqual(['region:0', 'keyman:1']);
    expect(keys(sectionsOf(d, 'basic'))).toEqual(['info:0']);
    expect(keys(tabsOf(moveTab(d, 'keyman', 0)))).toEqual(['keyman:0', 'basic:1']);
    expect(moveSection(d, 'region', 'nope', 0)).toBe(d);
  });

  it('sets columns between 1 and 3, and visibility', () => {
    const d = startDraft(entry);
    expect(setColumns(d, 'info', 5).entry.screen.sections[0].columns).toBe(3);
    expect(setColumns(d, 'info', 0).entry.screen.sections[0].columns).toBe(1);
    expect(setVisible(d, 'phone', false).entry.fields.fields[1].visible).toBe(false);
  });

  it('adds sections and tabs with a free id, the fixed title key and trimmed titles in both languages', () => {
    let d = addTab(startDraft(entry), titles);
    expect(d.entry.screen.tabs[2]).toEqual({ id: 'tab_2', labelKey: 'lead.tab.tab_2', order: 2 });
    d = addSection(d, 'tab_2', titles);
    expect(d.entry.screen.sections[3]).toEqual({ id: 'section_2', tabId: 'tab_2', titleKey: 'lead.section.section_2', order: 0, columns: 2 });
    expect(freeId(d, 'section')).toBe('section_3');
    expect(d.newLabels).toEqual([{ key: 'lead.tab.tab_2', 'ko-KR': 'Ko', 'en-US': 'En' }, { key: 'lead.section.section_2', 'ko-KR': 'Ko', 'en-US': 'En' }]);
    expect(addSection(d, 'basic', { 'ko-KR': ' ', 'en-US': 'x' })).toBe(d);
    expect(addSection(d, 'nope', titles)).toBe(d);
  });

  it('removes only empty sections and tabs (never the last tab) and forgets the titles they took', () => {
    const d = startDraft(entry);
    expect(removeSection(d, 'info')).toBeUndefined();
    expect(removeTab(d, 'basic')).toBeUndefined();
    let e = addSection(addTab(d, titles), 'tab_2', titles);
    expect(removeTab(e, 'tab_2')).toBeUndefined();
    e = removeSection(e, 'section_2')!;
    expect(e.newLabels.map(l => l.key)).toEqual(['lead.tab.tab_2']);
    e = removeTab(e, 'tab_2')!;
    expect(e.newLabels).toEqual([]);
    expect(e.entry).toEqual(entry);
    const one = removeTab(removeSection(moveField(d, 'km', 'info', 9), 'keyman')!, 'keyman')!;
    expect(one.entry.screen.tabs.map(t => t.id)).toEqual(['basic']);
    const bare: ScreenEntry = { screen: { ...entry.screen, tabs: [entry.screen.tabs[0]], sections: [] }, fields: { ...entry.fields, fields: [] } };
    expect(removeTab(startDraft(bare), 'basic')).toBeUndefined();
  });

  it('lists what changed against the published screen', () => {
    const d = setColumns(moveField(startDraft(entry), 'phone', 'region', 0), 'info', 1);
    expect(changes(entry, d)).toEqual({ fields: ['phone', 'mail', 'sido', 'addr'], sections: ['info'], tabs: [] });
    expect(changeCount(entry, startDraft(entry))).toBe(0);
    expect(changeCount(entry, d)).toBe(5);
  });

  it('undo and redo, at most 50 steps; a no-op edit adds no step', () => {
    const a = startDraft(entry), b = setVisible(a, 'phone', false), c = setColumns(b, 'info', 1);
    let h = pushHistory(pushHistory(startHistory(a), b), c);
    expect(pushHistory(h, h.present)).toBe(h);
    h = undo(h); expect(h.present).toBe(b);
    h = undo(h); expect(h.present).toBe(a);
    expect(undo(h)).toBe(h);
    h = redo(h); expect(h.present).toBe(b);
    expect(pushHistory(h, c).future).toEqual([]);
    let long = startHistory(a);
    for (let i = 0; i < 60; i++) long = pushHistory(long, setColumns(long.present, 'info', (i % 3) + 1));
    expect(long.past.length).toBe(50);
  });
});
