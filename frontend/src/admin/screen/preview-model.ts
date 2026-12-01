// The preview of the edited screen (F6-3): the published UI model with this one screen replaced by the draft, shown as the
// engine's own detail screen. A made-up record shows each text field's name as its value; nothing is read from the data.
import type { EngineUiModel, FieldValue, RecordData } from '@dio-crm/engine-ui';
import type { Draft, Locale } from './screen-model';
import type { ScreenEditorModel } from './screen-api';

type UiScreen = EngineUiModel['screens'][number];
const TEXT_TYPES = new Set(['text']);

/** The text of a tab or section title: the published one, or the draft's new title in this locale, or the key. */
export function titleOf(model: ScreenEditorModel, d: Draft, key: string, id: string, kind: 'tab' | 'section'): string {
  const fresh = d.newLabels.find(l => l.key === key);
  if (fresh) return fresh[(model.ui.locale as Locale)] ?? fresh['ko-KR'];
  const screen = model.ui.screens.find(s => s.key === model.screen);
  const found = kind === 'tab' ? screen?.tabs.find(t => t.id === id)?.label : screen?.sections.find(s => s.id === id)?.title;
  return found ?? key;
}
export const fieldLabel = (model: ScreenEditorModel, key: string) => model.ui.fields.find(f => f.key === key)?.label ?? key;

/** The draft as a UI screen (key `detail`, so the engine's detail view draws it whatever screen is edited). */
export function previewScreen(model: ScreenEditorModel, d: Draft): UiScreen {
  const { screen, fields } = d.entry;
  return {
    key: 'detail', create: false,
    tabs: [...screen.tabs].sort((a, b) => a.order - b.order).map(t => ({ id: t.id, label: titleOf(model, d, t.labelKey, t.id, 'tab'), order: t.order })),
    sections: [...screen.sections].sort((a, b) => a.order - b.order).map(s => ({ id: s.id, tabId: s.tabId, title: titleOf(model, d, s.titleKey, s.id, 'section'), order: s.order, columns: s.columns })),
    fields: [...fields.fields].sort((a, b) => a.order - b.order).map(f => ({ key: f.key, sectionId: f.sectionId, label: fieldLabel(model, f.key), visible: f.visible, required: f.required, readOnly: f.readOnly, order: f.order })),
  };
}
export function previewModel(model: ScreenEditorModel, d: Draft): EngineUiModel {
  return { ...model.ui, screens: [previewScreen(model, d)], actions: [], related: [], access: { read: true, create: false } };
}
export function previewRecord(model: ScreenEditorModel): RecordData {
  const values: Record<string, FieldValue> = {};
  for (const f of model.ui.fields) values[f.key] = TEXT_TYPES.has(f.type) ? f.label : null;
  return { id: 'preview', values };
}
