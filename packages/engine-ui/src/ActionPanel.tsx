// Engine action buttons on the detail screen (F3-6). A button opens a small form with the action's inputs and its
// confirmation text; running it calls the host, and the screen reloads the record. The server decides everything again.
// F5-5: an action that goes to approval carries a mark, and its form says a request will be sent instead.
import { useState } from 'react';
import type { UiAction } from '@dio-crm/engine';
import type { EngineUiModel, Failure, LookupQuery, RecordHit } from './types';
import { RecordPicker } from './RecordPicker';
import { TEXT, errorWithFix, failureOf, textOf } from './text';
import { APPROVAL_TEXT, say } from './approval-text';
import { ruleMessages } from './rules';

export interface ActionPanelProps {
  model: EngineUiModel;
  run: (action: string, inputs: Record<string, string | boolean>) => Promise<unknown>;
  onDone: () => void;
  /** F4-4: the actions the server says may run now (state, workflow); undefined shows every offered action. */
  available?: readonly string[];
  /** F5-3: the actions that would go to approval now (marked, with the approval confirmation). */
  approvalActions?: readonly string[];
  /** F7: actions an admin rule turns off now; shown off, with the rules' messages. */
  ruleOff?: readonly { action: string; rules: readonly string[] }[];
  /** The action whose form is open first (tests). */
  initialOpen?: string;
  /** F11-2: searches records by name for reference inputs; without it they are number boxes. */
  findRecords?: (object: string, query: LookupQuery) => Promise<RecordHit[]>;
}

/** The form's inputs as strings, empty ones left out (the server treats a missing input as empty). */
export function actionInputsFrom(form: { elements: { namedItem(name: string): unknown } }, action: UiAction): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const i of action.inputs) {
    const el = form.elements.namedItem(i.key) as { value?: unknown; checked?: unknown } | null;
    // F11-1: a boolean input is a check box (always sent); a date-time is sent as an ISO instant.
    if (i.type === 'boolean') { out[i.key] = el?.checked === true; continue; }
    const v = typeof el?.value === 'string' ? el.value.trim() : '';
    if (!v) continue;
    const at = i.type === 'datetime' ? new Date(v) : undefined;
    out[i.key] = at && !Number.isNaN(at.getTime()) ? at.toISOString() : v;
  }
  return out;
}

const INPUT_TYPE: Record<string, string> = { date: 'date', datetime: 'datetime-local' };
function ActionInputField({ input: i }: { input: UiAction['inputs'][number] }) {
  if (i.type === 'enum') return <select name={i.key} required={i.required} defaultValue=""><option value="" />{(i.options ?? []).map(o => <option key={o.code} value={o.code}>{o.label}</option>)}</select>;
  if (i.type === 'boolean') return <input name={i.key} type="checkbox" />;
  return <input name={i.key} type={INPUT_TYPE[i.type] ?? 'text'} inputMode={i.type === 'reference' ? 'numeric' : undefined} maxLength={i.maxLength} required={i.required} />;
}

export function ActionPanel({ model, run, onDone, available, approvalActions = [], ruleOff = [], initialOpen, findRecords }: ActionPanelProps) {
  const [open, setOpen] = useState<string | undefined>(initialOpen);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | undefined>();
  const actions = available ? model.actions.filter(a => available.includes(a.key)) : model.actions;
  const off = model.actions.filter(a => !actions.includes(a) && ruleOff.some(o => o.action === a.key));
  if (!actions.length && !off.length) return null;
  const current = actions.find(a => a.key === open);
  return (
    <section className="engine-section engine-action-panel" data-engine="actions">
      <div className="engine-actions">
        {actions.map(a => (
          <button key={a.key} type="button" className="engine-button" data-action={a.key} data-approval={approvalActions.includes(a.key) ? 'required' : undefined} onClick={() => { setOpen(a.key); setFailure(undefined); setPicks({}); }}>
            {a.label}{approvalActions.includes(a.key) && <span className="engine-count" data-approval-mark>{say(model, APPROVAL_TEXT.badge)}</span>}
          </button>
        ))}
        {off.map(a => (
          <button key={a.key} type="button" className="engine-button" data-action={a.key} data-rule-off="true" disabled title={ruleMessages(model, ruleOff.find(o => o.action === a.key)?.rules).join(' ')}>{a.label}</button>
        ))}
      </div>
      {off.length > 0 && <p className="engine-rule-hint" data-rule-off-hint>{off.map(a => `${a.label}: ${ruleMessages(model, ruleOff.find(o => o.action === a.key)?.rules).join(' ')}`).join(' · ')}</p>}
      {current && (
        <form className="engine-form" data-action-form={current.key} onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          try { await run(current.key, actionInputsFrom(e.currentTarget, current)); setOpen(undefined); onDone(); }
          catch (err) { setFailure(failureOf(err)); }
          finally { setBusy(false); }
        }}>
          <p>{approvalActions.includes(current.key) ? say(model, APPROVAL_TEXT.confirm) : current.confirm}</p>
          {current.inputs.map(i => {
            const caption = <span>{i.label}{i.required ? ` (${textOf(model, TEXT.required)})` : ''}</span>;
            if (!(i.type === 'reference' && i.lookup && i.referenceObject && findRecords)) return <label key={i.key} className="engine-cell">{caption}<ActionInputField input={i} /></label>;
            // F11-2: a picker by name; under `within`, only records of what the other input picked (nothing before it).
            const up = i.within && current.inputs.some(x => x.key === i.within!.input && x.lookup) ? { field: i.within.field, value: picks[i.within.input] ?? '' } : undefined;
            const pick = (v: string) => setPicks(p => ({ ...Object.fromEntries(Object.entries(p).filter(([k]) => !current.inputs.some(x => x.within?.input === i.key && x.key === k))), [i.key]: v }));
            return <div key={i.key} className="engine-cell" data-action-input={i.key}>{caption}
              <RecordPicker model={model} id={`engine-action-${i.key}`} name={i.key} object={i.referenceObject} value={picks[i.key] ?? ''} disabled={busy} required={i.required} parent={up} findRecords={findRecords} onChange={pick} /></div>;
          })}
          {failure && <div className="engine-error" role="alert" data-action-failure>
            <p>{errorWithFix(model, failure.code)}</p>
            {/* F11-6: each refused input by its label, with how to fix it. */}
            {failure.errors.map((e, n) => { const input = current.inputs.find(i => i.key === e.field);
              return <p key={n} data-failure-field={e.field}>{input ? `${input.label}: ` : ''}{errorWithFix(model, e.code, input ? { label: input.label } : undefined)}</p>; })}
          </div>}
          <div className="engine-actions">
            <button type="button" className="engine-button" onClick={() => setOpen(undefined)}>{textOf(model, TEXT.cancel)}</button>
            <button type="submit" className="engine-button engine-primary" disabled={busy}>{textOf(model, TEXT.actionRun)}</button>
          </div>
        </form>
      )}
    </section>
  );
}
