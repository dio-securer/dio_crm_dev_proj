// One input by field type (F2-5), shared by the form and the stage bar's key fields (F10-4).
import type { UiField, UiOption } from './types';
import type { InputValue } from './form-values';

const INPUT_TYPE: Record<string, string> = { integer: 'number', decimal: 'number', date: 'date', datetime: 'datetime-local' };

export function FieldInput({ field, id, value, disabled, invalid, describedBy, required, onChange, options = field.options ?? [] }: {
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

