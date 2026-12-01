// Engine action buttons on the detail screen (F3-6). A button opens a small form with the action's inputs and its
// confirmation text; running it calls the host, and the screen reloads the record. The server decides everything again.
// F5-5: an action that goes to approval carries a mark, and its form says a request will be sent instead.
import { useState } from 'react';
import type { UiAction } from '@dio-crm/engine';
import type { EngineUiModel, Failure } from './types';
import { TEXT, errorText, failureOf, textOf } from './text';
import { APPROVAL_TEXT, say } from './approval-text';

export interface ActionPanelProps {
  model: EngineUiModel;
  run: (action: string, inputs: Record<string, string>) => Promise<unknown>;
  onDone: () => void;
  /** F4-4: the actions the server says may run now (state, workflow); undefined shows every offered action. */
  available?: readonly string[];
  /** F5-3: the actions that would go to approval now (marked, with the approval confirmation). */
  approvalActions?: readonly string[];
  /** The action whose form is open first (tests). */
  initialOpen?: string;
}

/** The form's inputs as strings, empty ones left out (the server treats a missing input as empty). */
export function actionInputsFrom(form: { elements: { namedItem(name: string): unknown } }, action: UiAction): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of action.inputs) {
    const el = form.elements.namedItem(i.key) as { value?: unknown } | null;
    const v = typeof el?.value === 'string' ? el.value.trim() : '';
    if (v) out[i.key] = v;
  }
  return out;
}

export function ActionPanel({ model, run, onDone, available, approvalActions = [], initialOpen }: ActionPanelProps) {
  const [open, setOpen] = useState<string | undefined>(initialOpen);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | undefined>();
  const actions = available ? model.actions.filter(a => available.includes(a.key)) : model.actions;
  if (!actions.length) return null;
  const current = actions.find(a => a.key === open);
  return (
    <section className="engine-section engine-action-panel" data-engine="actions">
      <div className="engine-actions">
        {actions.map(a => (
          <button key={a.key} type="button" className="engine-button" data-action={a.key} data-approval={approvalActions.includes(a.key) ? 'required' : undefined} onClick={() => { setOpen(a.key); setFailure(undefined); }}>
            {a.label}{approvalActions.includes(a.key) && <span className="engine-count" data-approval-mark>{say(model, APPROVAL_TEXT.badge)}</span>}
          </button>
        ))}
      </div>
      {current && (
        <form className="engine-form" data-action-form={current.key} onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          try { await run(current.key, actionInputsFrom(e.currentTarget, current)); setOpen(undefined); onDone(); }
          catch (err) { setFailure(failureOf(err)); }
          finally { setBusy(false); }
        }}>
          <p>{approvalActions.includes(current.key) ? say(model, APPROVAL_TEXT.confirm) : current.confirm}</p>
          {current.inputs.map(i => (
            <label key={i.key} className="engine-cell">
              <span>{i.label}{i.required ? ` (${textOf(model, TEXT.required)})` : ''}</span>
              <input name={i.key} type="text" inputMode={i.type === 'reference' ? 'numeric' : undefined} maxLength={i.maxLength} required={i.required} />
            </label>
          ))}
          {failure && <p className="engine-error" role="alert">{errorText(model, failure.code)}</p>}
          <div className="engine-actions">
            <button type="button" className="engine-button" onClick={() => setOpen(undefined)}>{textOf(model, TEXT.cancel)}</button>
            <button type="submit" className="engine-button engine-primary" disabled={busy}>{textOf(model, TEXT.actionRun)}</button>
          </div>
        </form>
      )}
    </section>
  );
}
