// F6-3/F6-4: the screen editor draws the board (tabs, sections, fields with locks), the preview as the engine's detail view,
// and the stage controls; publish and roll back only for those who may. Texts come from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { ScreenEditor } from './ScreenEditor';
import { previewModel, previewRecord, previewScreen, titleOf } from './preview-model';
import { addSection, moveField, setVisible, startDraft } from './screen-model';
import type { ScreenEditorModel } from './screen-api';
import type { ScreenEntry } from './screen-model';

const entry: ScreenEntry = {
  screen: { entity: 'lead', screenKey: 'detail', tabs: [{ id: 'basic', labelKey: 'lead.tab.basic', order: 0 }],
    sections: [{ id: 'info', tabId: 'basic', titleKey: 'lead.section.info', order: 0, columns: 2 }, { id: 'region', tabId: 'basic', titleKey: 'lead.section.region', order: 1, columns: 1 }] },
  fields: { entity: 'lead', extensionDefinitions: [], fields: [
    { key: 'name', sectionId: 'info', labelKey: 'lead.field.name', order: 0, visible: true, required: true, readOnly: false },
    { key: 'updated', sectionId: 'info', labelKey: 'lead.field.updated', order: 1, visible: true, required: false, readOnly: true },
    { key: 'sido', sectionId: 'region', labelKey: 'lead.field.sido', order: 0, visible: true, required: false, readOnly: false }] },
};
const model = (canPublish: boolean): ScreenEditorModel => ({
  object: 'lead', screen: 'detail', screens: ['create', 'detail'], entry, publishedVersionId: 7, canPublish,
  ui: {
    locale: 'en-US', object: { key: 'lead', label: 'Lead', pluralLabel: 'Leads' }, listViews: [], related: [], actions: [], texts: {},
    fields: [
      { key: 'name', type: 'text', label: 'Hospital', required: true, system: false, readOnly: false, deprecated: false },
      { key: 'updated', type: 'datetime', label: 'Updated', required: false, system: true, readOnly: true, deprecated: false },
      { key: 'sido', type: 'text', label: 'Province', required: false, system: false, readOnly: false, deprecated: false }],
    screens: [{ key: 'detail', create: false, tabs: [{ id: 'basic', label: 'Basic', order: 0 }],
      sections: [{ id: 'info', tabId: 'basic', title: 'Info', order: 0, columns: 2 }, { id: 'region', tabId: 'basic', title: 'Region', order: 1, columns: 1 }], fields: [] }],
  },
});
const actions = { stage: async () => ({ ok: true as const, id: 8 }), publish: async () => ({ id: 8 }), rollback: async () => ({ id: 6 }), files: async () => [] };
const render = (m: ScreenEditorModel) => renderToStaticMarkup(<ScreenEditor model={m} actions={actions} open={() => undefined} reload={() => undefined} />);

describe('screen editor (F6-3, F6-4)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('draws tabs, sections and fields with locks, the screen picker and the preview', () => {
    const html = render(model(false));
    expect(html).toContain('data-tab="basic"');
    expect(html).toContain('data-section="info"');
    expect(html).toContain('data-field="updated"');
    expect(html).toContain(i18n.t('screenEditor.readOnly'));
    expect(html).toContain(i18n.t('screenEditor.required'));
    expect(html).toContain('draggable="true"');
    expect(html).toContain(i18n.t('screenEditor.screen_create'));
    expect(html).toContain('data-engine="detail"');
    expect(html).toContain('Province');
    expect(html).toContain(i18n.t('screenEditor.hiddenHint'));
  });

  it('shows publish and roll back only to those who may; stage is off while nothing changed', () => {
    expect(render(model(false))).not.toContain('data-screen-rollback');
    expect(render(model(true))).toContain('data-screen-rollback');
    expect(render(model(true))).not.toContain('data-screen-publish');
    expect(render(model(true))).toMatch(/data-screen-stage="true" disabled=""/);
  });

  it('every text key the editor uses exists in both languages', () => {
    const k = Object.keys((ko as Record<string, Record<string, string>>).screenEditor).sort();
    expect(Object.keys((en as Record<string, Record<string, string>>).screenEditor).sort()).toEqual(k);
    for (const nav of ['engineScreens', 'engineWorkflows']) for (const l of [ko, en]) expect((l as Record<string, Record<string, string>>).nav[nav]).toBeTruthy();
  });
});

describe('screen editor preview (F6-3)', () => {
  it('draws the draft as the detail screen: moved fields, hidden ones off, new titles in the locale', () => {
    const m = model(false);
    let d = moveField(startDraft(entry), 'sido', 'info', 0);
    d = setVisible(d, 'updated', false);
    d = addSection(d, 'basic', { 'ko-KR': 'K', 'en-US': 'Extra' });
    const s = previewScreen(m, d);
    expect(s.key).toBe('detail');
    expect(s.fields.filter(f => f.sectionId === 'info').map(f => f.key)).toEqual(['sido', 'name', 'updated']);
    expect(s.fields.find(f => f.key === 'updated')!.visible).toBe(false);
    expect(s.sections.map(x => x.title)).toEqual(['Info', 'Region', 'Extra']);
    expect(titleOf(m, d, 'lead.section.region', 'region', 'section')).toBe('Region');
    const pm = previewModel(m, d);
    expect(pm.screens).toHaveLength(1);
    expect(pm.actions).toEqual([]);
    expect(previewRecord(m).values).toEqual({ name: 'Hospital', updated: null, sido: 'Province' });
  });
});
