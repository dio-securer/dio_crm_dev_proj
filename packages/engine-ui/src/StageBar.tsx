// The stage bar of the detail screen (F10-4, docs/framework/design/F10-lead.md §5): the workflow's stages (passed, current,
// ahead, and the closing ones last), and under it the current stage's key fields, changed in place with the same save as
// the form. Moving to another stage stays an action button; the server checks every value and rule again.
import { useState } from 'react';
import type { EngineUiModel, FieldValue, RecordData, UiField, UserHit } from './types';
import { FieldInput } from './FieldInput';
import { UserInput } from './UserInput';
import { FormErrors, FormState, NO_ERRORS, fromInput, linkedOptions, setLinked, toInput } from './form-values';
import { formRuleEffects } from './rules';
import { DisplayOptions, TEXT, displayValue, fieldOf, textOf } from './text';

export type StageStep = { state: string; label: string; place: 'passed' | 'current' | 'ahead' };

/** The stages in display order: the open ones in workflow order, then the closing ones (only the current one once closed). */
export function stageSteps(model: EngineUiModel, current: FieldValue | undefined): StageStep[] {
  const st = model.stages;
  if (!st) return [];
  const label = (code: string) => fieldOf(model, st.field)?.options?.find(o => o.code === code)?.label ?? code;
  const open = st.states.filter(s => !st.ends.includes(s)), closed = st.ends.includes(String(current));
  const at = closed ? open.length : open.indexOf(String(current));
  const steps: StageStep[] = open.map((state, i) => ({ state, label: label(state), place: at < 0 ? 'ahead' : i < at ? 'passed' : i === at ? 'current' : 'ahead' }));
  const ends = closed ? [String(current)] : st.ends;
  return [...steps, ...ends.map(state => ({ state, label: label(state), place: (closed ? 'current' : 'ahead') as StageStep['place'] }))];
}

/** The key fields of the record's stage that the screen model has (unreadable ones were already left out). */
export function keyFieldsOf(model: EngineUiModel, current: FieldValue | undefined): { fields: UiField[]; guide?: string } {
  const d = model.stages?.details.find(x => x.state === current);
  return { fields: (d?.keyFields ?? []).map(k => fieldOf(model, k)).filter((f): f is UiField => !!f), guide: d?.guide };
}

export interface StageBarProps {
  model: EngineUiModel; record: RecordData; display?: DisplayOptions;
  /** False shows the key fields read-only (a record locked by an open approval request). */
  editable: boolean;
  /** Saves the changed key fields; the errors of a refused save come back. */
  save: (values: Record<string, FieldValue>) => Promise<{ ok: true } | { ok: false; errors: FormErrors }>;
  findUsers?: (text: string) => Promise<UserHit[]>;
}

export function StageBar({ model, record, display, editable, save, findUsers }: StageBarProps) {
  const current = model.stages ? record.values[model.stages.field] : undefined;
  const { fields, guide } = keyFieldsOf(model, current);
  const initial: FormState = Object.fromEntries(fields.map(f => [f.key, toInput(f, record.values[f.key])]));
  const [state, setState] = useState<FormState>(initial);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);
  if (!model.stages) return null;
  const values: Record<string, FieldValue> = { ...record.values };
  for (const f of fields) values[f.key] = fromInput(f, state[f.key] ?? '');
  const ruled = formRuleEffects(model, values, record.values);
  const changed = fields.filter(f => (state[f.key] ?? '') !== initial[f.key]);
  const submit = async () => {
    setBusy(true);
    const result = await save(Object.fromEntries(changed.map(f => [f.key, values[f.key]])));
    setBusy(false);
    setErrors(result.ok ? NO_ERRORS : result.errors);
  };
  return (
    <section className="engine-stage" data-stage-bar data-state={String(current ?? '')}>
      <ol className="engine-stage-steps" aria-label={textOf(model, TEXT.stage)}>
        {stageSteps(model, current).map((s, i) => (
          <li key={s.state} className={`engine-stage-step engine-stage-${s.place}`} data-step={s.state} aria-current={s.place === 'current' ? 'step' : undefined}>
            <span className="engine-stage-dot" aria-hidden="true">{s.place === 'passed' ? '\u2713' : i + 1}</span><small>{s.label}</small>
          </li>))}
      </ol>
      {guide && <p className="engine-stage-guide">{guide}</p>}
      {fields.length > 0 && (
        <div className="engine-stage-fields" data-key-fields>
          {errors.form.length > 0 && <div className="engine-banner" role="alert">{errors.form.map((m, i) => <p key={i}>{m}</p>)}</div>}
          <div className="engine-grid engine-stage-grid">
            {fields.filter(f => !ruled.hidden[f.key]).map(f => {
              const id = `engine-stage-${f.key}`, messages = errors.fields[f.key] ?? [];
              const above = f.dependsOn ? state[f.dependsOn] ?? (record.values[f.dependsOn] == null ? '' : String(record.values[f.dependsOn])) : undefined;
              const locked = !editable || f.readOnly || !!ruled.readOnly[f.key] || (!!f.dependsOn && !above);
              return (
                <div key={f.key} className={`engine-cell${messages.length ? ' engine-invalid' : ''}`} data-key-field={f.key}>
                  <label htmlFor={id}>{f.label}</label>
                  {locked && (!editable || f.readOnly)
                    ? <p className="engine-stage-value">{displayValue(model, f, record.values[f.key], display)}</p>
                    : f.format === 'user' && findUsers
                      ? <UserInput model={model} id={id} name={f.key} value={String(state[f.key] ?? '')} disabled={busy || locked} required={false} invalid={messages.length > 0} findUsers={findUsers} onChange={v => setState(s => ({ ...s, [f.key]: v }))} />
                      : <FieldInput field={f} id={id} value={state[f.key] ?? ''} disabled={busy || locked} required={false} invalid={messages.length > 0}
                        describedBy={messages.length ? `${id}-error` : undefined} options={linkedOptions(f, above)} onChange={v => setState(s => setLinked(fields, s, f.key, v))} />}
                  {messages.length > 0 && <p id={`${id}-error`} className="engine-error" role="alert">{messages.join(' ')}</p>}
                </div>
              );
            })}
          </div>
          {editable && <button type="button" className="engine-button engine-primary" data-stage-save disabled={busy || changed.length === 0} onClick={() => void submit()}>{textOf(model, TEXT.save)}</button>}
        </div>
      )}
    </section>
  );
}
