// The base code admin screen: pick a code group (main_cd), edit its codes in a table (names in both languages,
// in use, order), add a code, and import from the ERP: preview what would be added, renamed and turned off, then apply.
// A code is never deleted, only turned off. Texts from i18n (G04), colours from the design tokens (G05).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAIN_CD, changedRows, newRow, planCounts, rowProblems } from './base-code-model';
import type { BaseCode, BaseCodeGroup, ImportPlan } from './base-code-model';
import '../screen/screen-editor.css';
import '../fields/field-editor.css';

export interface BaseCodeViewProps {
  groups: BaseCodeGroup[];
  main: string;
  codes: BaseCode[];
  onPick: (main: string) => void;
  onSave: (rows: BaseCode[]) => Promise<void>;
  onPreview: () => Promise<{ source: string; plan: ImportPlan }>;
  onApply: () => Promise<{ added: number; changed: number; turnedOff: number }>;
}

export function BaseCodeView({ groups, main, codes, onPick, onSave, onPreview, onApply }: BaseCodeViewProps) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<BaseCode[]>(codes);
  const [pick, setPick] = useState(main);
  const [preview, setPreview] = useState<{ source: string; plan: ImportPlan } | null>(null);
  const [status, setStatus] = useState('');
  const changed = changedRows(codes, rows);
  const problems = changed.flatMap(r => rowProblems(rows, r));
  const set = (i: number, patch: Partial<BaseCode>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const fail = (e: unknown) => setStatus(t('baseCode.failed', { code: (e as Error).message }));

  return (
    <section className="screen-editor" data-base-codes={main}>
      <header className="screen-editor-head">
        <h2>{t('baseCode.title')}</h2>
        {status && <span role="status">{status}</span>}
      </header>
      <p className="screen-editor-hint">{t('baseCode.hint')}</p>
      <form onSubmit={e => { e.preventDefault(); if (MAIN_CD.test(pick)) onPick(pick); }} data-base-code-pick>
        <label>{t('baseCode.group')} <input list="base-code-groups" value={pick} onChange={e => setPick(e.target.value.toUpperCase())} /></label>
        <datalist id="base-code-groups">{groups.map(g => <option key={g.mainCd} value={g.mainCd}>{g.nameKo}</option>)}</datalist>
        <button type="submit" disabled={!MAIN_CD.test(pick)}>{t('baseCode.open')}</button>
      </form>
      {main && <>
        <table className="field-editor-table" data-base-code-table>
          <thead><tr>
            <th>{t('baseCode.code')}</th><th>{t('baseCode.nameKo')}</th><th>{t('baseCode.nameEn')}</th>
            <th>{t('baseCode.use')}</th><th>{t('baseCode.order')}</th><th>{t('baseCode.origin')}</th>
          </tr></thead>
          <tbody>{rows.map((r, i) => {
            const saved = codes.some(c => c.subCd === r.subCd);
            return (
              <tr key={`${i}`} data-base-code={r.subCd}>
                <td><input value={r.subCd} readOnly={saved} onChange={e => set(i, { subCd: e.target.value.trim() })} aria-label={t('baseCode.code')} /></td>
                <td><input value={r.nameKo} onChange={e => set(i, { nameKo: e.target.value })} aria-label={t('baseCode.nameKo')} /></td>
                <td><input value={r.nameEn} onChange={e => set(i, { nameEn: e.target.value })} aria-label={t('baseCode.nameEn')} /></td>
                <td><input type="checkbox" checked={r.useYn} onChange={e => set(i, { useYn: e.target.checked })} aria-label={t('baseCode.use')} /></td>
                <td><input type="number" value={r.sortNo} onChange={e => set(i, { sortNo: Number(e.target.value) })} aria-label={t('baseCode.order')} /></td>
                <td>{t(`baseCode.origin_${r.origin}`)}</td>
              </tr>);
          })}</tbody>
        </table>
        {problems.length > 0 && <ul className="screen-editor-issues" data-base-code-problems>{[...new Set(problems)].map(p => <li key={p}>{t(`baseCode.problem_${p}`)}</li>)}</ul>}
        <p>
          <button type="button" onClick={() => setRows([...rows, newRow(main, rows)])}>{t('baseCode.add')}</button>{' '}
          <button type="button" data-base-code-save disabled={!changed.length || problems.length > 0}
            onClick={() => { void onSave(changed).then(() => setStatus(t('baseCode.saved', { count: changed.length })), fail); }}>
            {t('baseCode.save', { count: changed.length })}
          </button>
        </p>
        <aside className="screen-editor-preview" data-base-code-import>
          <h3>{t('baseCode.importTitle')}</h3>
          <p className="screen-editor-hint">{t('baseCode.importHint')}</p>
          <button type="button" onClick={() => { void onPreview().then(setPreview, fail); }}>{t('baseCode.preview')}</button>
          {preview && <>
            <p data-base-code-plan>{t('baseCode.planCounts', { source: preview.source, ...planCounts(preview.plan) })}</p>
            <ul>{[...preview.plan.add.map(c => [c, 'add'] as const), ...preview.plan.change.map(c => [c, 'change'] as const), ...preview.plan.turnOff.map(c => [c, 'turnOff'] as const)]
              .map(([c, kind]) => <li key={`${kind}-${c.subCd}`}>{t(`baseCode.plan_${kind}`)} <code>{c.subCd}</code> {c.nameKo}</li>)}</ul>
            <button type="button" data-base-code-apply disabled={!(preview.plan.add.length + preview.plan.change.length + preview.plan.turnOff.length)}
              onClick={() => { void onApply().then(r => { setPreview(null); setStatus(t('baseCode.applied', r)); }, fail); }}>{t('baseCode.apply')}</button>
          </>}
        </aside>
      </>}
    </section>
  );
}
