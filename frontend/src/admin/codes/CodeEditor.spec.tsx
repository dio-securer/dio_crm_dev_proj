// F11-4: the code editor draws a group's values with names in both languages and the stage controls; a locked group (workflow
// states, regions, linked groups) is shown only with its reason; the change list holds the whole list. Texts from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { CodeEditor } from './CodeEditor';
import { CodeIndexView } from './CodeEditorScreen';
import { codeChangesOf, codeProblemsOf } from './code-model';
import type { CodeGroupModel } from './code-model';

const L = (k: string, e: string) => ({ 'ko-KR': k, 'en-US': e });
const group = (patch: Partial<CodeGroupModel> = {}): CodeGroupModel => ({
  key: 'lead_inflow_source', uses: ['lead.inflow_source'], count: 2, active: 1, publishedVersionId: 7, canPublish: true,
  values: [{ code: 'WEB', labels: L('Web-ko', 'Web'), active: true }, { code: 'FAX', labels: L('Fax-ko', 'Fax'), active: false }], ...patch,
});
const actions = { stage: async () => ({ ok: true as const, id: 8 }), publish: async () => ({ id: 8 }), rollback: async () => ({ id: 6 }), files: async () => [] };
const draw = (m: CodeGroupModel) => renderToStaticMarkup(<MemoryRouter><CodeEditor model={m} actions={actions} reload={() => undefined} /></MemoryRouter>);

describe('code editor (F11-4)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('draws the values editable, published codes read only, the uses and the stage controls', () => {
    const html = draw(group());
    expect(html).toContain('data-code-editor="lead_inflow_source"');
    expect(html).toContain('data-field-options');
    expect(html).toContain('lead.inflow_source');
    expect(html).toMatch(/readOnly=""|readonly=""/);
    expect(html).not.toContain(`>${i18n.t('fieldEditor.removeOption')}<`);
    expect(html).toMatch(/data-screen-stage="true" disabled=""/);
    expect(html).toContain('data-screen-rollback');
    expect(draw(group({ canPublish: false }))).not.toContain('data-screen-rollback');
  });

  it('shows a locked group only, with its reason, and no stage controls', () => {
    for (const lock of ['workflow', 'region', 'linked'] as const) {
      const html = draw(group({ lock }));
      expect(html).toContain(`data-code-lock="${lock}"`);
      expect(html).toContain(i18n.t(`codeEditor.lock_${lock}`));
      expect(html).not.toContain('data-field-options');
      expect(html).not.toContain('data-screen-stage');
      expect(html).toContain('data-code-value="FAX"');
    }
  });

  it('stages the whole list when it changed, and finds what the server would refuse', () => {
    const m = group();
    expect(codeChangesOf(m, m.values.map(v => ({ ...v, labels: { ...v.labels } })))).toEqual([]);
    const next = [...m.values, { code: 'EVENT', labels: L('Event-ko', 'Event'), active: true }];
    expect(codeChangesOf(m, next)).toEqual([{ group: 'lead_inflow_source', values: next }]);
    expect(codeChangesOf(m, [m.values[1], m.values[0]])[0].values.map(v => v.code)).toEqual(['FAX', 'WEB']);
    expect(codeProblemsOf(next)).toEqual([]);
    expect(codeProblemsOf([...next, { code: 'web', labels: L('', 'x'), active: true }])).toEqual(['optionCode', 'label']);
    expect(codeProblemsOf([])).toEqual(['options']);
  });

  it('lists the groups with how many values are in use and which are view only', () => {
    const html = renderToStaticMarkup(<MemoryRouter><CodeIndexView groups={[group(), { ...group({ lock: 'workflow' }), key: 'lead_status' }]} /></MemoryRouter>);
    expect(html).toContain('href="/engine-admin/codes/lead_inflow_source"');
    expect(html).toContain(i18n.t('codeEditor.count', { active: 1, count: 2 }));
    expect(html).toContain('data-code-lock="workflow"');
  });

  it('every text key the editor uses exists in both languages', () => {
    expect(Object.keys(en.codeEditor).sort()).toEqual(Object.keys(ko.codeEditor).sort());
    expect(en.nav.engineCodes && ko.nav.engineCodes).toBeTruthy();
  });
});
