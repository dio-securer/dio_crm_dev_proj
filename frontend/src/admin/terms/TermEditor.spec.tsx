// F12-6: the dictionary editor's change list (only what changed) and its first draw (both languages, missing marked).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../../i18n/locales/en-US/common.json';
import { TermEditor } from './TermEditor';
import { termChangesOf } from './term-api';
import type { TermEntry } from './term-api';

const entries: TermEntry[] = [
  { key: 'menu.lead', texts: { 'ko-KR': 'L-ko', 'en-US': 'Leads' }, missing: [] },
  { key: 'menu.new_one', texts: { 'ko-KR': 'N-ko' }, missing: ['en-US'] },
];
const index = { prefixes: [{ prefix: 'menu', count: 2, missing: 1 }], locales: ['ko-KR', 'en-US'], publishedVersionId: 7, canPublish: true };
const actions = { stage: async () => ({ ok: true as const, id: 1 }), publish: async () => ({ id: 1 }), rollback: async () => ({ id: 1 }), files: async () => [] };

describe('dictionary editor (F12-6)', () => {
  beforeAll(async () => { await i18n.use(initReactI18next).init({ resources: { 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } }); });

  it('lists only the languages whose text changed, trimmed', () => {
    expect(termChangesOf(entries, { 'menu.lead': { 'ko-KR': 'L-ko', 'en-US': ' Lead list ' }, 'menu.new_one': { 'en-US': 'New' } }))
      .toEqual([{ key: 'menu.lead', texts: { 'en-US': 'Lead list' } }, { key: 'menu.new_one', texts: { 'en-US': 'New' } }]);
    expect(termChangesOf(entries, { 'menu.lead': { 'en-US': 'Leads' } })).toEqual([]);
  });

  it('shows both languages side by side and marks a missing translation', () => {
    const html = renderToStaticMarkup(<TermEditor index={index} page={{ entries, total: 2, publishedVersionId: 7, canPublish: true }}
      query={{ prefix: 'menu' }} onQuery={() => undefined} actions={actions} reload={() => undefined} />);
    expect(html).toContain('data-term-key="menu.lead"');
    expect(html).toContain('Leads');
    expect(html).toMatch(/data-term-key="menu.new_one" data-term-missing="true"/);
    expect(html).toContain('data-term-total');
    expect(html).toContain('No translation');
  });
});
