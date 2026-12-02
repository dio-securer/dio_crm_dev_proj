// The key fields of each state (F10-4, docs/framework/design/F10-lead.md §5): the fields the detail screen shows under the
// stage bar while a record is in that state (at most 8), and a guide text by its term key. The server checks the names.
import { useTranslation } from 'react-i18next';
import { MAX_KEY_FIELDS, Workflow, setStateDetail, stateDetailOf, toggleKeyField } from './workflow-model';

export interface StateDetailsEditorProps {
  workflow: Workflow; fields: { key: string; label: string }[]; stateLabel: (code: string) => string; onChange: (next: Workflow) => void;
}

export function StateDetailsEditor({ workflow: w, fields, stateLabel, onChange }: StateDetailsEditorProps) {
  const { t } = useTranslation();
  return (
    <fieldset data-workflow-details>
      <legend>{t('workflowEditor.details')}</legend>
      <p>{t('workflowEditor.detailsHint', { max: MAX_KEY_FIELDS })}</p>
      {w.states.map(state => {
        const d = stateDetailOf(w, state), full = d.keyFields.length >= MAX_KEY_FIELDS;
        return (
          <details key={state} data-state-detail={state}>
            <summary>{stateLabel(state)} · {d.keyFields.length}</summary>
            <div className="workflow-states">{fields.map(f => {
              const on = d.keyFields.includes(f.key);
              return <label key={f.key}><input type="checkbox" data-key-field={f.key} checked={on} disabled={!on && full} onChange={() => onChange(toggleKeyField(w, state, f.key))} /> {f.label}</label>;
            })}</div>
            <label>{t('workflowEditor.guideKey')} <input aria-label={`${t('workflowEditor.guideKey')} ${stateLabel(state)}`} maxLength={100} value={d.guideKey ?? ''}
              onChange={e => onChange(setStateDetail(w, { ...d, guideKey: e.target.value.trim() || undefined }))} /></label>
          </details>
        );
      })}
    </fieldset>
  );
}
