// The record picker of a reference field or action input (F11-2): search the referenced object's records by name and pick
// one; the value is the record's id. Under a parent (`parent`), only records of that parent are offered, and nothing is
// offered before the parent is picked. The server checks the id again (row access, NOT_IN_PARENT).
import { useEffect, useState } from 'react';
import type { EngineUiModel, LookupQuery, RecordHit } from './types';
import { TEXT, textOf } from './text';

export interface RecordPickerProps {
  model: EngineUiModel; id: string; name: string; object: string; value: string; disabled: boolean; required: boolean; invalid?: boolean; describedBy?: string;
  /** The name of the current value when the screen knows it (a record's labels); null when the user cannot read it. */
  label?: string | null;
  /** The parent reference the records must lie under; `value: ''` means the parent is not picked yet. */
  parent?: { field: string; value: string };
  /** F16-5: the reference field asking (`<object>.<field>`); the server then offers only what its condition allows. */
  asking?: string;
  findRecords: (object: string, query: LookupQuery) => Promise<RecordHit[]>;
  onChange: (value: string) => void;
}

export function RecordPicker({ model, id, name, object, value, disabled, required, invalid, describedBy, label, parent, asking, findRecords, onChange }: RecordPickerProps) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<RecordHit[]>([]);
  const [picked, setPicked] = useState<RecordHit | undefined>();
  const waiting = parent !== undefined && parent.value === '';
  const parentValue = parent?.value, parentField = parent?.field;
  useEffect(() => {
    if (disabled || waiting || !text.trim()) { setHits([]); return; }
    let live = true;
    const query: LookupQuery = { text: text.trim(), ...(parentField && parentValue ? { ref: { field: parentField, value: parentValue } } : {}), ...(asking ? { for: asking } : {}) };
    findRecords(object, query).then(r => { if (live) setHits(r); }, () => { if (live) setHits([]); });
    return () => { live = false; };
  }, [text, disabled, waiting, object, parentField, parentValue, asking, findRecords]);
  const known = picked && picked.id === value ? picked.name : label;
  const shown = value === '' ? '' : known === null ? textOf(model, TEXT.refHidden) : known || `#${value}`;
  return (
    <div className="engine-user engine-ref" data-ref-input={name}>
      <input id={id} name={name} type="hidden" value={value} required={required} aria-invalid={invalid || undefined} aria-describedby={describedBy} />
      <output className="engine-user-current" data-ref-current>{shown || textOf(model, TEXT.userNone)}</output>
      {!disabled && <>
        <input type="search" aria-label={textOf(model, TEXT.refSearch)} disabled={waiting} placeholder={textOf(model, waiting ? TEXT.refParentFirst : TEXT.refSearch)} value={text} maxLength={100} onChange={e => setText(e.target.value)} data-ref-search />
        {value !== '' && <button type="button" className="engine-button" onClick={() => { setPicked(undefined); onChange(''); }}>{textOf(model, TEXT.userClear)}</button>}
        {hits.length > 0 && <ul className="engine-user-hits" data-ref-hits>{hits.map(h => (
          <li key={h.id}><button type="button" data-ref-hit={h.id} onClick={() => { setPicked(h); setText(''); setHits([]); onChange(h.id); }}>{h.name || `#${h.id}`}</button></li>
        ))}</ul>}
      </>}
    </div>
  );
}
