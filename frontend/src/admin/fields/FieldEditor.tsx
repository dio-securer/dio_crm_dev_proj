// The field editor (F8-3, docs/framework/design/F8-fields.md §7): the object's fields as a table, one field's pane or a new
// field's form, the changes in words, and the stage panel shared with the other editors. The server applies the change list
// and checks it again (what keeps stored values valid, uses, load checks, the comparison with the published version).
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StagePanel } from '../screen/StagePanel';
import type { StageActions } from '../screen/StagePanel';
import { FieldPane } from './FieldPane';
import { NewFieldForm } from './NewFieldForm';
import { CompanyUsage } from './CompanyUsage';
import { changesOf, draftsOf, newField, problemsOf } from './field-model';
import type { FieldChange, FieldDraft, FieldEditorModel, NewFieldDraft } from './field-model';
import '../screen/screen-editor.css';
import './field-editor.css';

export interface FieldEditorProps {
  model: FieldEditorModel;
  actions: Omit<StageActions, 'stage'> & { stage: (changes: FieldChange[], note: string) => ReturnType<StageActions['stage']> };
  reload: () => void;
}
type Selected = { kind: 'field'; key: string } | { kind: 'new'; index: number } | undefined;

export function FieldEditor({ model, actions, reload }: FieldEditorProps) {
  const { t } = useTranslation();
  const start = useMemo(() => draftsOf(model), [model]);
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>(start);
  const [added, setAdded] = useState<NewFieldDraft[]>([]);
  const [selected, setSelected] = useState<Selected>();
  const [usage, setUsage] = useState(false);
  const changes = changesOf(model, drafts, added);
  const problems = problemsOf(model, drafts, added);
  const changed = changes.length > 0;
  const field = selected?.kind === 'field' ? model.fields.find(f => f.key === selected.key) : undefined;

  useEffect(() => {
    if (!changed) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  const describe = (c: FieldChange) => {
    const key = c.op === 'add' ? (c.field as { key: string }).key : String(c.key);
    return t(`fieldEditor.change_${c.op}`, { field: model.fields.find(f => f.key === key)?.label ?? key });
  };
  return (
    <section className="screen-editor" data-field-editor={model.object}>
      <header className="screen-editor-head">
        <div>
          <h2>{t('fieldEditor.title')} · {model.label}</h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: model.publishedVersionId })}</p>
        </div>
        <span role="status" data-field-changed={changed}>{changed ? t('fieldEditor.changed', { count: changes.length }) : t('screenEditor.noChanges')}</span>
      </header>
      <p className="screen-editor-hint">{t('fieldEditor.hint')}</p>
      <div className="screen-editor-layout">
        <div>
          <table className="field-editor-table" data-field-table>
            <thead><tr><th>{t('fieldEditor.name')}</th><th>{t('fieldEditor.key')}</th><th>{t('fieldEditor.type')}</th><th>{t('fieldEditor.state')}</th></tr></thead>
            <tbody>{model.fields.map(f => {
              const d = drafts[f.key];
              return (
                <tr key={f.key} data-field-row={f.key} aria-selected={selected?.kind === 'field' && selected.key === f.key}>
                  <td><button type="button" onClick={() => setSelected({ kind: 'field', key: f.key })}>{f.label}</button></td>
                  <td><code>{f.key}</code></td>
                  <td>{t(`fieldEditor.type_${f.type}`, { defaultValue: f.type })}</td>
                  <td>{[f.system && t('fieldEditor.system'), d?.required && t('fieldEditor.required'), d?.hidden && t('fieldEditor.hidden')].filter(Boolean).join(', ')}</td>
                </tr>);
            })}</tbody>
          </table>
          <nav className="screen-editor-buttons" aria-label={t('fieldEditor.newFields')}>
            {added.map((n, i) => <button key={i} type="button" aria-pressed={selected?.kind === 'new' && selected.index === i} onClick={() => setSelected({ kind: 'new', index: i })}>{n.key || t('fieldEditor.newField')}</button>)}
            <button type="button" data-field-usage-toggle aria-pressed={usage} onClick={() => setUsage(u => !u)}>{t('fieldEditor.usage')}</button>
            <button type="button" data-field-add onClick={() => { setAdded(a => [...a, newField(model.companyCode)]); setSelected({ kind: 'new', index: added.length }); }}>{t('fieldEditor.add')}</button>
          </nav>
          {usage && <CompanyUsage model={model} drafts={drafts} />}
          {field && drafts[field.key] && <FieldPane field={field} draft={drafts[field.key]} onChange={d => setDrafts(ds => ({ ...ds, [field.key]: d }))}
            onReset={() => setDrafts(ds => ({ ...ds, [field.key]: start[field.key] }))} />}
          {selected?.kind === 'new' && added[selected.index] && <NewFieldForm draft={added[selected.index]} screens={model.screens}
            onChange={d => setAdded(a => a.map((x, i) => (i === selected.index ? d : x)))}
            onRemove={() => { setAdded(a => a.filter((_, i) => i !== selected.index)); setSelected(undefined); }} />}
        </div>
        <aside className="screen-editor-preview" aria-label={t('fieldEditor.changes')} data-field-changes>
          <h3>{t('fieldEditor.changes')}</h3>
          <ul>{changes.length ? changes.map((c, i) => <li key={i}>{describe(c)}</li>) : <li>{t('screenEditor.noChanges')}</li>}</ul>
          {problems.length > 0 && <ul className="screen-editor-issues" data-field-problems>{problems.map((p, i) => <li key={i}>{p.key}: {t(`fieldEditor.problem_${p.problem}`)}</li>)}</ul>}
          <StagePanel canPublish={model.canPublish} changeCount={changed && !problems.length ? changes.length : 0} onProblems={() => undefined} onPublished={reload}
            actions={{ ...actions, stage: note => actions.stage(changes, note) }} />
        </aside>
      </div>
    </section>
  );
}
