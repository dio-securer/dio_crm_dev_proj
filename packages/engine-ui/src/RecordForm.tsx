// The generic create / edit form (F2-5): the screen's sections and fields as inputs by field type. The server checks
// the values; a refused save comes back as errors that are shown under their fields.
import { FormEvent, useState } from 'react';
import type { EngineUiModel, FieldValue, RecordData, UiField, UiOption, UserHit } from './types';
import { UserInput } from './UserInput';
import { FormMode, PlacedField, formScreen, placeScreen } from './layout';
import { FormErrors, FormState, InputValue, NO_ERRORS, fromInput, initialState, linkedOptions, payloadOf, setLinked } from './form-values';
import { formRuleEffects, ruleMessages } from './rules';
import { TEXT, textOf } from './text';

export interface RecordFormProps {
  model: EngineUiModel; mode: FormMode;
  /** The record being edited (edit only). */
  record?: RecordData;
  errors?: FormErrors; busy?: boolean;
  onSubmit: (values: Record<string, FieldValue>) => void;
  onCancel: () => void;
  /** Starting input values, over the record's (used by tests and to keep input after a refused save). */
  initialInput?: FormState;
  /** F10-3: searches the company's users for `format: user` fields; without it they are text boxes. */
  findUsers?: (text: string) => Promise<UserHit[]>;
}

const INPUT_TYPE: Record<string, string> = { integer: 'number', decimal: 'number', date: 'date', datetime: 'datetime-local' };

function FieldInput({ field, id, value, disabled, invalid, describedBy, required, onChange, options = field.options ?? [] }: {
  field: UiField; id: string; value: InputValue; disabled: boolean; invalid: boolean; describedBy?: string; required: boolean; onChange: (value: InputValue) => void; options?: UiOption[];
}) {
  const common = { id, name: field.key, disabled, required, 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy };
  if (field.type === 'boolean') return <input {...common} required={false} type="checkbox" checked={value === true} onChange={e => onChange(e.target.checked)} />;
  if (field.type === 'enum') {
    const current = String(value);
    return (
      <select {...common} value={current} onChange={e => onChange(e.target.value)}>
        <option value="" />
        {/* A stored code that is no longer active stays selectable, so opening the form does not silently change it. */}
        {current !== '' && !options.some(o => o.code === current) && <option value={current}>{current}</option>}
        {options.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
      </select>
    );
  }
  const step = field.type === 'decimal' ? 'any' : field.type === 'integer' ? 1 : undefined;
  return <input {...common} type={INPUT_TYPE[field.type] ?? 'text'} step={step} maxLength={field.type === 'text' ? field.maxLength : undefined} value={String(value)} onChange={e => onChange(e.target.value)} />;
}

export function RecordForm({ model, mode, record, errors = NO_ERRORS, busy = false, onSubmit, onCancel, initialInput, findUsers }: RecordFormProps) {
  const screen = formScreen(model, mode);
  const tabs = screen ? placeScreen(model, screen) : [];
  const [initial] = useState<FormState>(() => initialState(tabs, record));
  const [state, setState] = useState<FormState>(() => ({ ...initial, ...initialInput }));
  const submit = (event: FormEvent) => { event.preventDefault(); if (!busy) onSubmit(payloadOf(tabs, mode, state, initial)); };
  // F7: the admin rules on the values as typed (hidden, required) and as loaded (read-only); the server checks again.
  const current: Record<string, FieldValue> = { ...record?.values };
  for (const { field } of tabs.flatMap(t => t.sections).flatMap(s => s.fields)) if (state[field.key] !== undefined) current[field.key] = fromInput(field, state[field.key]);
  const ruled = formRuleEffects(model, current, mode === 'edit' ? record?.values : undefined);
  const title = mode === 'create' ? `${model.object.label} · ${textOf(model, TEXT.create)}` : `${model.object.label} · ${textOf(model, TEXT.edit)}`;
  const fromRecord = (key: string): InputValue | undefined => { const v = record?.values[key]; return v === null || v === undefined ? undefined : String(v); };
  const cell = ({ screen: placed, field }: PlacedField) => {
    if (ruled.hidden[field.key]) return null;
    const id = `engine-field-${field.key}`, messages = errors.fields[field.key] ?? [];
    const locked = ruled.readOnly[field.key], needed = ruled.required[field.key];
    // F10-2: a linked choice offers only the children of the value above, and waits (locked) until that has a value.
    const above = field.dependsOn ? state[field.dependsOn] ?? fromRecord(field.dependsOn) : undefined;
    const waiting = !!field.dependsOn && (above === undefined || above === '');
    const disabled = busy || placed.readOnly || field.readOnly || !!locked || waiting, required = !disabled && (placed.required || field.required || !!needed);
    const hints = ruleMessages(model, [...(locked ?? []), ...(disabled ? [] : needed ?? [])]);
    return (
      <div key={field.key} className={`engine-cell${messages.length ? ' engine-invalid' : ''}`} data-field={field.key}>
        <label htmlFor={id}>{placed.label}{required && <span className="engine-required" title={textOf(model, TEXT.required)}> *</span>}</label>
        {field.format === 'user' && findUsers
          ? <UserInput model={model} id={id} name={field.key} value={String(state[field.key] ?? '')} disabled={disabled} required={required} invalid={messages.length > 0}
            describedBy={messages.length ? `${id}-error` : undefined} findUsers={findUsers} onChange={value => setState(s => ({ ...s, [field.key]: value }))} />
          : <FieldInput field={field} id={id} value={state[field.key] ?? ''} disabled={disabled} required={required} invalid={messages.length > 0}
            describedBy={messages.length ? `${id}-error` : undefined} options={linkedOptions(field, above)} onChange={value => setState(s => setLinked(model.fields, s, field.key, value))} />}
        {hints.length > 0 && <p className="engine-rule-hint" data-rule-hint={field.key}>{hints.join(' ')}</p>}
        {messages.length > 0 && <p id={`${id}-error`} className="engine-error" role="alert">{messages.join(' ')}</p>}
      </div>
    );
  };
  return (
    <form className="engine-page" data-engine="form" data-mode={mode} data-object={model.object.key} noValidate onSubmit={submit}>
      <header className="engine-header">
        <h1>{title}</h1>
        <div className="engine-actions">
          <button type="button" className="engine-button" onClick={onCancel} disabled={busy}>{textOf(model, TEXT.cancel)}</button>
          <button type="submit" className="engine-button engine-primary" disabled={busy}>{textOf(model, TEXT.save)}</button>
        </div>
      </header>
      {errors.form.length > 0 && <div className="engine-banner" role="alert">{errors.form.map((message, i) => <p key={i}>{message}</p>)}</div>}
      {tabs.map(tab => (
        <fieldset key={tab.id} className="engine-tab-group" data-tab={tab.id}>
          {tabs.length > 1 && <legend>{tab.label}</legend>}
          {tab.sections.map(section => (
            <section key={section.id} className="engine-section" data-section={section.id}>
              <h2>{section.title}</h2>
              <div className="engine-grid" style={{ gridTemplateColumns: `repeat(${section.columns}, minmax(0, 1fr))` }}>{section.fields.map(cell)}</div>
            </section>
          ))}
        </fieldset>
      ))}
    </form>
  );
}
