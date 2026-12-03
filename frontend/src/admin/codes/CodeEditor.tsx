// The code editor (F11-4): one code group's values as a table (code, names in both languages, in use, order), what changed,
// and the stage panel shared with the other editors. Workflow states, regions and linked groups are shown only, with the
// reason. The server applies the change list and checks it again (removed values, code format, the load checks).
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { StagePanel } from '../screen/StagePanel';
import type { StageActions } from '../screen/StagePanel';
import { OptionsTable } from '../fields/OptionsTable';
import { LOCALES } from '../fields/field-model';
import type { Option } from '../fields/field-model';
import { codeChangesOf, codeProblemsOf } from './code-model';
import type { CodeChange, CodeGroupModel } from './code-model';
import '../screen/screen-editor.css';
import '../fields/field-editor.css';

export interface CodeEditorProps {
  model: CodeGroupModel;
  actions: Omit<StageActions, 'stage'> & { stage: (changes: CodeChange[], note: string) => ReturnType<StageActions['stage']> };
  reload: () => void;
}

export function CodeEditor({ model, actions, reload }: CodeEditorProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Option[]>(model.values);
  const changes = model.lock ? [] : codeChangesOf(model, values);
  const problems = changes.length ? codeProblemsOf(values) : [];
  const changed = changes.length > 0;

  useEffect(() => {
    if (!changed) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  return (
    <section className="screen-editor" data-code-editor={model.key}>
      <header className="screen-editor-head">
        <div>
          <h2>{t('codeEditor.title')} · <code>{model.key}</code></h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: model.publishedVersionId })} · <Link to="/engine-admin/codes">{t('codeEditor.index')}</Link></p>
        </div>
        <span role="status" data-code-changed={changed}>{changed ? t('codeEditor.changed') : t('screenEditor.noChanges')}</span>
      </header>
      <p className="screen-editor-hint">{t('codeEditor.hint')}</p>
      <p data-code-uses>{t('codeEditor.uses')}: {model.uses.length ? model.uses.join(', ') : t('codeEditor.noUses')}</p>
      {model.lock ? <>
        <p role="note" data-code-lock={model.lock}>{t(`codeEditor.lock_${model.lock}`)}</p>
        <table className="field-editor-table" data-code-table>
          <thead><tr><th>{t('fieldEditor.optionCode')}</th>{LOCALES.map(l => <th key={l}>{t(`fieldEditor.label_${l}`)}</th>)}<th>{t('fieldEditor.optionActive')}</th></tr></thead>
          <tbody>{model.values.map(v => (
            <tr key={v.code} data-code-value={v.code}><td><code>{v.code}</code></td>{LOCALES.map(l => <td key={l}>{v.labels[l]}</td>)}<td>{v.active ? '✓' : ''}</td></tr>
          ))}</tbody>
        </table>
      </> : <div className="screen-editor-layout">
        <div><OptionsTable options={values} published={model.values.map(v => v.code)} onChange={setValues} /></div>
        <aside className="screen-editor-preview" aria-label={t('fieldEditor.changes')} data-code-changes>
          {problems.length > 0 && <ul className="screen-editor-issues" data-code-problems>{problems.map(p => <li key={p}>{t(`fieldEditor.problem_${p}`)}</li>)}</ul>}
          <StagePanel canPublish={model.canPublish} changeCount={changed && !problems.length ? 1 : 0} onProblems={() => undefined} onPublished={reload}
            actions={{ ...actions, stage: note => actions.stage(changes, note) }} />
        </aside>
      </div>}
    </section>
  );
}
