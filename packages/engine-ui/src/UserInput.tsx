// The user picker of a `format: user` field (F10-3): search the company's users by name and pick one; the value is the
// user's id. Without a search (the host gives none) the field stays a text box. Empty means "me" where the object fills it.
import { useEffect, useState } from 'react';
import type { EngineUiModel, UserHit } from './types';
import { TEXT, textOf } from './text';

export interface UserInputProps {
  model: EngineUiModel; id: string; name: string; value: string; disabled: boolean; required: boolean; invalid: boolean; describedBy?: string;
  findUsers: (text: string) => Promise<UserHit[]>;
  onChange: (value: string) => void;
}

export function UserInput({ model, id, name, value, disabled, required, invalid, describedBy, findUsers, onChange }: UserInputProps) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<UserHit[]>([]);
  const [picked, setPicked] = useState<UserHit | undefined>();
  useEffect(() => {
    if (disabled || !text.trim()) { setHits([]); return; }
    let live = true;
    findUsers(text.trim()).then(list => { if (live) setHits(list); }, () => { if (live) setHits([]); });
    return () => { live = false; };
  }, [text, disabled, findUsers]);
  const shown = picked && picked.id === value ? `${picked.name}${picked.unit ? ` · ${picked.unit}` : ''}` : value;
  return (
    <div className="engine-user" data-user-input={name}>
      <input id={id} name={name} type="hidden" value={value} required={required} aria-invalid={invalid || undefined} aria-describedby={describedBy} />
      <output className="engine-user-current" data-user-current>{shown || textOf(model, TEXT.userNone)}</output>
      {!disabled && <>
        <input type="search" aria-label={textOf(model, TEXT.userSearch)} placeholder={textOf(model, TEXT.userSearch)} value={text} onChange={e => setText(e.target.value)} data-user-search />
        {value !== '' && <button type="button" className="engine-button" onClick={() => { setPicked(undefined); onChange(''); }}>{textOf(model, TEXT.userClear)}</button>}
        {hits.length > 0 && <ul className="engine-user-hits" data-user-hits>{hits.map(h => (
          <li key={h.id}><button type="button" onClick={() => { setPicked(h); setText(''); setHits([]); onChange(h.id); }}>{h.name}{h.unit ? ` · ${h.unit}` : ''}</button></li>
        ))}</ul>}
      </>}
    </div>
  );
}
