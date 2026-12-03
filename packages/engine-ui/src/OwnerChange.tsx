// Many records' owner at once (F10-5): the rows picked in the list, a person from the user picker, one request. The server
// changes all or none; a refusal is shown with its message and nothing changes.
import { useState } from 'react';
import type { EngineUiModel, Failure, UserHit } from './types';
import { UserInput } from './UserInput';
import { TEXT, errorWithFix, failureOf, textOf } from './text';

export interface OwnerChangeProps {
  model: EngineUiModel; selected: string[];
  findUsers: (text: string) => Promise<UserHit[]>;
  change: (ids: string[], owner: string) => Promise<unknown>;
  onDone: () => void;
}

export function OwnerChange({ model, selected, findUsers, change, onDone }: OwnerChangeProps) {
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | undefined>();
  const run = async () => {
    setBusy(true); setFailure(undefined);
    try { await change(selected, owner); setOwner(''); onDone(); } catch (error) { setFailure(failureOf(error)); } finally { setBusy(false); }
  };
  return (
    <div className="engine-owner-change" data-owner-change>
      <span>{textOf(model, TEXT.ownerSelected).replace('{count}', String(selected.length))}</span>
      <UserInput model={model} id="engine-owner-change" name="owner" value={owner} disabled={busy} required={false} invalid={!!failure} findUsers={findUsers} onChange={setOwner} />
      <button type="button" className="engine-button engine-primary" disabled={busy || !owner || selected.length === 0} onClick={run}>{textOf(model, TEXT.ownerChange)}</button>
      {failure && <p className="engine-error" role="alert">{errorWithFix(model, failure.code)}</p>}
    </div>
  );
}

/** F10-5: after a save, how many records look like this one (a notice only; the save stands). */
export function DuplicateNote({ model, duplicates }: { model: EngineUiModel; duplicates: { key: string[]; count: number }[] }) {
  const label = (key: string) => model.fields.find(f => f.key === key)?.label ?? key;
  return (
    <div className="engine-banner engine-notice" role="status" data-duplicates>
      {duplicates.map(d => <p key={d.key.join('+')}>{textOf(model, TEXT.duplicates).replace('{fields}', d.key.map(label).join(' + ')).replace('{count}', String(d.count))}</p>)}
    </div>
  );
}
