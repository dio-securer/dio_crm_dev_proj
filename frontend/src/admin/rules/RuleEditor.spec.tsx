// F7-4: the rule editor draws the rule list, the selected rule's form (trigger, rows, effects, messages), the try-it panel
// and the stage controls; publish and roll back only for those who may. Texts come from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { RuleEditor } from './RuleEditor';
import type { RuleEditorModel } from './rule-api';

const model = (canPublish: boolean): RuleEditorModel => ({
  object: 'lead', label: 'Lead', publishedVersionId: 4, canPublish,
  rules: [{ id: 'lock', trigger: 'DISPLAY', condition: { op: 'eq', field: 'status', value: 'CONVERTED' }, effects: [{ target: 'phone', readOnly: true }], errorKey: 'lead.rule.lock' }],
  fields: [{ key: 'status', label: 'Status', type: 'enum', required: true, options: [{ code: 'CONVERTED', label: 'Converted' }] }, { key: 'phone', label: 'Phone', type: 'text', required: false }],
  actions: [{ key: 'convert', label: 'Convert' }],
  messages: { 'lead.rule.lock': { 'ko-KR': 'K', 'en-US': 'Locked' } },
});
const actions = { stage: async () => ({ ok: true as const, id: 5 }), publish: async () => ({ id: 5 }), rollback: async () => ({ id: 3 }), files: async () => [] };
const render = (m: RuleEditorModel) => renderToStaticMarkup(<RuleEditor model={m} locale="en-US" actions={actions} reload={() => undefined} />);

describe('rule editor (F7-4)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('draws the list, the rule form, the try-it panel and the hint', () => {
    const html = render(model(false));
    expect(html).toContain('data-rule="lock"');
    expect(html).toContain('data-rule-form="lock"');
    expect(html).toContain('data-rule-row="0"');
    expect(html).toContain('data-rule-effect="0"');
    expect(html).toContain('data-rule-try');
    expect(html).toContain(i18n.t('ruleEditor.hint'));
    expect(html).toContain(i18n.t('ruleEditor.effect_readOnly'));
  });

  it('stage is off while nothing changed; roll back only for those who may', () => {
    expect(render(model(true))).toMatch(/data-screen-stage="true" disabled=""/);
    expect(render(model(true))).toContain('data-screen-rollback');
    expect(render(model(false))).not.toContain('data-screen-rollback');
  });

  it('every text key the editor uses exists in both languages', () => {
    expect(Object.keys(en.ruleEditor).sort()).toEqual(Object.keys(ko.ruleEditor).sort());
    expect([ko.nav.engineRules, en.nav.engineRules, ko.screenEditor.fileRemoved, en.screenEditor.fileRemoved].every(Boolean)).toBe(true);
  });
});
