// The dictionary editor (F12-6): pick a prefix (lead, account, engine, menu, code …) or search a key or text, see every key
// with its text in both languages side by side, the keys missing a language marked, change texts and stage them with the
// stage panel shared with the other editors. New keys come with the field, menu and code editors; this only changes texts.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StagePanel } from '../screen/StagePanel';
import type { StageActions } from '../screen/StagePanel';
import { LOCALES } from '../fields/field-model';
import { termChangesOf } from './term-api';
import type { TermChange, TermIndex, TermPage, TermQuery } from './term-api';
import '../screen/screen-editor.css';
import '../fields/field-editor.css';
import './term-editor.css';

export interface TermEditorProps {
  index: TermIndex;
  page?: TermPage;
  query: TermQuery;
  onQuery: (query: TermQuery) => void;
  actions: Omit<StageActions, 'stage'> & { stage: (changes: TermChange[], note: string) => ReturnType<StageActions['stage']> };
  reload: () => void;
}

export function TermEditor({ index, page, query, onQuery, actions, reload }: TermEditorProps) {
  const { t } = useTranslation();
  const [edited, setEdited] = useState<Record<string, Record<string, string>>>({});
  const [text, setText] = useState(query.q ?? '');
  const entries = page?.entries ?? [];
  const changes = termChangesOf(entries, edited);
  const empty = changes.some(c => Object.values(c.texts).some(v => !v));
  const put = (key: string, locale: string, value: string) => setEdited(e => ({ ...e, [key]: { ...(e[key] ?? {}), [locale]: value } }));
  return (
    <section className="screen-editor" data-term-editor>
      <header className="screen-editor-head">
        <div>
          <h2>{t('termEditor.title')}</h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: index.publishedVersionId })}</p>
        </div>
        <span role="status" data-term-changed={changes.length > 0}>{changes.length ? t('termEditor.changed', { count: changes.length }) : t('screenEditor.noChanges')}</span>
      </header>
      <p className="screen-editor-hint">{t('termEditor.hint')}</p>
      <form className="term-editor-query" onSubmit={e => { e.preventDefault(); onQuery({ ...query, q: text.trim() || undefined, prefix: text.trim() ? undefined : query.prefix }); }}>
        <label>{t('termEditor.prefix')} <select value={query.prefix ?? ''} onChange={e => { setText(''); onQuery({ prefix: e.target.value || undefined, missing: query.missing }); }}>
          <option value="">{t('termEditor.pick')}</option>
          {index.prefixes.map(p => <option key={p.prefix} value={p.prefix}>{p.prefix} ({p.count}{p.missing ? ` · ${t('termEditor.missingCount', { count: p.missing })}` : ''})</option>)}
        </select></label>
        <label>{t('termEditor.search')} <input value={text} onChange={e => setText(e.target.value)} /></label>
        <label><input type="checkbox" checked={!!query.missing} onChange={e => onQuery({ ...query, missing: e.target.checked })} /> {t('termEditor.onlyMissing')}</label>
        <button type="submit">{t('termEditor.find')}</button>
      </form>
      {page && <p className="screen-editor-hint" data-term-total>{t('termEditor.total', { shown: entries.length, total: page.total })}</p>}
      <div className="screen-editor-layout">
        <div>
          <table className="field-editor-table" data-term-table>
            <thead><tr><th>{t('termEditor.key')}</th>{LOCALES.map(l => <th key={l}>{t(`fieldEditor.label_${l}`)}</th>)}</tr></thead>
            <tbody>{entries.map(e => (
              <tr key={e.key} data-term-key={e.key} data-term-missing={e.missing.length > 0}>
                <td><code>{e.key}</code></td>
                {LOCALES.map(l => (
                  <td key={l}>
                    <textarea rows={1} aria-label={`${e.key} ${t(`fieldEditor.label_${l}`)}`} maxLength={2000} value={edited[e.key]?.[l] ?? e.texts[l] ?? ''}
                      placeholder={e.missing.includes(l) ? t('termEditor.missing') : undefined} onChange={ev => put(e.key, l, ev.target.value)} />
                  </td>))}
              </tr>))}
            </tbody>
          </table>
        </div>
        <aside className="screen-editor-preview" aria-label={t('fieldEditor.changes')}>
          {empty && <ul className="screen-editor-issues"><li>{t('termEditor.problemEmpty')}</li></ul>}
          <StagePanel canPublish={index.canPublish} changeCount={empty ? 0 : changes.length} onProblems={() => undefined} onPublished={() => { setEdited({}); reload(); }}
            actions={{ ...actions, stage: note => actions.stage(changes, note) }} />
        </aside>
      </div>
    </section>
  );
}
