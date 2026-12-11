// F13-303: the base code screen draws a group's rows with the ERP/CRM origin and the import controls; the model finds
// changed rows and the problems that stop a save. Texts from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { BaseCodeView } from './BaseCodeView';
import { PasteImport } from './PasteImport';
import { changedRows, newRow, rowProblems, type BaseCode } from './base-code-model';

const row = (subCd: string, nameKo: string, origin: 'ERP' | 'CRM' = 'ERP'): BaseCode =>
  ({ mainCd: 'BC527', subCd, nameKo, nameEn: nameKo, useYn: true, sortNo: 1, origin });

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ lng: 'ko-KR', resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } } });
});

describe('BaseCodeView', () => {
  it('draws the rows of the picked group', () => {
    const html = renderToStaticMarkup(<MemoryRouter><BaseCodeView groups={[{ mainCd: 'BC527', nameKo: 'G', nameEn: 'G' }]} main="BC527"
      codes={[row('BC52701', 'CASH')]} onPick={() => undefined} onSave={async () => undefined}
      onPreview={async () => ({ source: 'S', plan: { add: [], change: [], turnOff: [] } })} onApply={async () => ({ added: 0, changed: 0, turnedOff: 0 })} /></MemoryRouter>);
    expect(html).toContain('BC52701');
    expect(html).toContain('CASH');
  });
});

describe('base code model', () => {
  it('finds changed and new rows', () => {
    const saved = [row('A', 'x'), row('B', 'y')];
    const rows = [row('A', 'x'), { ...row('B', 'z') }, row('C', 'w', 'CRM')];
    expect(changedRows(saved, rows).map(r => r.subCd)).toEqual(['B', 'C']);
  });
  it('flags bad and duplicate rows', () => {
    const rows = [row('A', 'x'), row('A', ''), { ...row('a b', 'x') }];
    expect(rowProblems(rows, rows[1])).toEqual(['name', 'duplicate']);
    expect(rowProblems(rows, rows[2])).toEqual(['subCd']);
  });
  it('puts a new row after the last', () => {
    expect(newRow('BC527', [{ ...row('A', 'x'), sortNo: 7 }]).sortNo).toBe(8);
  });
});

describe('PasteImport (F13-307)', () => {
  it('draws the paste box with its preview button off until something is pasted', () => {
    const html = renderToStaticMarkup(<PasteImport run={async () => []} onApplied={() => undefined} />);
    expect(html).toContain('data-base-code-paste');
    expect(html).toContain('<textarea');
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});
