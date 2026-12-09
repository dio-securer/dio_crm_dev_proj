// F8-3: the field editor draws the field table, a field's pane (hide blocked with the places that use it, choices), a new
// field's form and the stage controls; publish and roll back only for those who may. Texts come from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { FieldEditor } from './FieldEditor';
import { FieldPane } from './FieldPane';
import { NewFieldForm } from './NewFieldForm';
import { CompanyUsage } from './CompanyUsage';
import { draftsOf, newField } from './field-model';
import type { FieldEditorModel } from './field-model';

const L = (k: string, e: string) => ({ 'ko-KR': k, 'en-US': e });
const model = (canPublish: boolean): FieldEditorModel => ({
  object: 'lead', label: 'Lead', locales: ['ko-KR', 'en-US'], publishedVersionId: 4, canPublish,
  screens: [{ key: 'create', sections: [{ id: 'info', label: 'Info' }] }],
  fields: [
    { key: 'owner', type: 'text', label: 'Owner', labels: L('o', 'Owner'), required: false, system: false, hidden: false, uses: ['objects[lead]/access/rules[#0]/ownerField'] },
    { key: 'kind', type: 'enum', label: 'Kind', labels: L('k', 'Kind'), required: false, system: false, hidden: false, uses: [], options: [{ code: 'A', labels: L('a', 'A'), active: true }] },
    { key: 'status', type: 'enum', label: 'Status', labels: L('s', 'Status'), required: true, system: false, hidden: false, uses: [], workflowState: true, options: [{ code: 'NEW', labels: L('n', 'New'), active: true }] },
  ],
});
const actions = { stage: async () => ({ ok: true as const, id: 5 }), publish: async () => ({ id: 5 }), rollback: async () => ({ id: 3 }), files: async () => [] };

describe('field editor (F8-3)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('draws the table, the hint and the add button; stage is off while nothing changed; roll back only for those who may', () => {
    const html = renderToStaticMarkup(<FieldEditor model={model(true)} actions={actions} reload={() => undefined} />);
    expect(html).toContain('data-field-row="owner"');
    expect(html).toContain('data-field-add');
    expect(html).toContain(i18n.t('fieldEditor.hint'));
    expect(html).toMatch(/data-screen-stage="true" disabled=""/);
    expect(html).toContain('data-screen-rollback');
    expect(renderToStaticMarkup(<FieldEditor model={model(false)} actions={actions} reload={() => undefined} />)).not.toContain('data-screen-rollback');
  });

  it('a used field cannot be hidden and lists the places; choices are editable except the workflow states', () => {
    const m = model(true), d = draftsOf(m);
    const pane = (k: string) => renderToStaticMarkup(<FieldPane field={m.fields.find(f => f.key === k)!} draft={d[k]} onChange={() => undefined} onReset={() => undefined} />);
    expect(pane('owner')).toMatch(/data-field-hide="true" disabled=""/);
    expect(pane('owner')).toContain('objects[lead]/access/rules[#0]/ownerField');
    expect(pane('kind')).toContain('data-field-options');
    expect(pane('kind')).toMatch(/readOnly=""|readonly=""/);
    expect(pane('status')).not.toContain('data-field-options');
    expect(pane('status')).toContain('data-field-pane="status"');
    expect(pane('status').replace(/&#x27;/g, "'")).toContain(i18n.t('fieldEditor.workflowHint'));
  });

  it('a new field form has the key, type, names, places', () => {
    const html = renderToStaticMarkup(<NewFieldForm draft={{ ...newField(), type: 'enum' }} screens={model(true).screens} onChange={() => undefined} onRemove={() => undefined} />);
    for (const k of ['data-field-key', 'data-field-type', 'data-field-options', 'data-field-place', 'data-field-companies']) expect(html).toContain(k);
  });

  it('F13-3: the usage table has a column per company; a field without companies is used by all', () => {
    const m = { ...model(true), companyCodes: ['DIO', 'PT'], fields: model(true).fields.map(f => (f.key === 'kind' ? { ...f, companyCodes: ['PT'] } : f)) };
    const html = renderToStaticMarkup(<CompanyUsage model={m} drafts={draftsOf(m)} />);
    expect(html).toContain('<code>DIO</code>');
    expect(html).toContain('data-field-usage-row="kind" data-field-usage-count="1"');
    expect(html).toContain('data-field-usage-row="owner" data-field-usage-count="all"');
    expect(renderToStaticMarkup(<FieldEditor model={m} actions={actions} reload={() => undefined} />)).toContain('data-field-usage-toggle');
  });

  it('every text key the editor uses exists in both languages', () => {
    expect(Object.keys(en.fieldEditor).sort()).toEqual(Object.keys(ko.fieldEditor).sort());
    expect(en.nav.engineFields && ko.nav.engineFields).toBeTruthy();
  });
});
