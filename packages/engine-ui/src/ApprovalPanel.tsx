// The approval panel of a record's detail screen (F5-5, docs/framework/design/F5-approval.md): the open request (approver,
// requester, time, reason) with the buttons its viewer may use, then the record's past requests. The approver approves
// (comment optional) or rejects (reason required); the requester withdraws. The server decides everything again.
import { useState } from 'react';
import type { ApprovalRequestView, DecisionKind, PendingApproval } from './approval-types';
import { APPROVAL_TEXT as A, personText, say, statusText, timeText } from './approval-text';
import type { EngineUiModel, Failure } from './types';
import { DisplayOptions, TEXT, errorWithFix, failureOf, textOf } from './text';

export interface ApprovalPanelProps {
  model: EngineUiModel;
  /** The open request as the actions answer names it; null or undefined when there is none. */
  pending?: PendingApproval | null;
  /** The record's requests, newest first. */
  items: readonly ApprovalRequestView[];
  decide: (requestId: string, kind: DecisionKind, body: Record<string, string>) => Promise<unknown>;
  onDone: () => void;
  display?: DisplayOptions;
  /** The decision form open first (tests). */
  initialOpen?: DecisionKind;
}

/** The buttons the viewer of an open request has: the approver approves or rejects, the requester withdraws. */
export function decisionsFor(pending: PendingApproval | null | undefined): DecisionKind[] {
  if (!pending) return [];
  return [...(pending.isApprover ? ['approve', 'reject'] as const : []), ...(pending.isRequester ? ['cancel'] as const : [])];
}

/** The body of a decision: approve sends `comment`, reject and withdraw send `reason`; empty text is left out. */
export function decisionBody(kind: DecisionKind, text: string): Record<string, string> {
  const v = text.trim();
  return v ? { [kind === 'approve' ? 'comment' : 'reason']: v } : {};
}

const LABEL: Record<DecisionKind, string> = { approve: A.approve, reject: A.reject, cancel: A.cancel };

export function ApprovalPanel({ model, pending, items, decide, onDone, display, initialOpen }: ApprovalPanelProps) {
  const allowed = decisionsFor(pending);
  const [open, setOpen] = useState<DecisionKind | undefined>(initialOpen && allowed.includes(initialOpen) ? initialOpen : undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | undefined>();
  if (!pending && !items.length) return null;
  const t = (key: string) => say(model, key);
  const actionLabel = (key: string) => model.actions.find(a => a.key === key)?.label ?? key;
  const request = pending ? items.find(r => r.id === pending.requestId) : undefined;
  const reason = request?.inputs.reason;
  const past = items.filter(r => r.status !== 'PENDING');
  return (
    <section className="engine-section engine-approval" data-engine="approval">
      <h2>{t(A.title)}</h2>
      {pending && (
        <div className="engine-banner engine-approval-open" data-approval="pending" data-request-id={pending.requestId}>
          <p><strong>{t(A.pending)}</strong> · {actionLabel(pending.actionKey)}</p>
          <p>{t(A.approver)} {personText(pending.approver, pending.approverName)} · {t(A.requester)} {personText(pending.requester, pending.requesterName)} · {t(A.requestedAt)} {timeText(model.locale, pending.requestedAt, display)}</p>
          {typeof reason === 'string' && reason && <p data-approval="reason">{t(A.reason)}: {reason}</p>}
          {allowed.length > 0 && (
            <div className="engine-actions">
              {allowed.map(k => <button key={k} type="button" className="engine-button" data-decision={k} onClick={() => { setOpen(k); setFailure(undefined); }}>{t(LABEL[k])}</button>)}
            </div>
          )}
        </div>
      )}
      {pending && open && (
        <form className="engine-form" data-decision-form={open} onSubmit={async e => {
          e.preventDefault();
          const text = (e.currentTarget.elements.namedItem('text') as { value?: unknown } | null)?.value;
          setBusy(true);
          try { await decide(pending.requestId, open, decisionBody(open, typeof text === 'string' ? text : '')); setOpen(undefined); onDone(); }
          catch (err) { setFailure(failureOf(err)); }
          finally { setBusy(false); }
        }}>
          <label className="engine-cell">
            <span>{t(open === 'approve' ? A.comment : A.reason)}{open === 'reject' ? ` (${textOf(model, TEXT.required)})` : ''}</span>
            <textarea name="text" maxLength={500} required={open === 'reject'} rows={3} />
          </label>
          {failure && <p className="engine-error" role="alert">{errorWithFix(model, failure.code)}</p>}
          <div className="engine-actions">
            <button type="button" className="engine-button" onClick={() => setOpen(undefined)}>{textOf(model, TEXT.cancel)}</button>
            <button type="submit" className="engine-button engine-primary" disabled={busy}>{t(LABEL[open])}</button>
          </div>
        </form>
      )}
      {past.length > 0 && (
        <div className="engine-table-wrap" data-approval="history">
          <table className="engine-table">
            <thead><tr>{[A.status, A.action, A.requester, A.approver, A.decidedAt, A.comment].map(k => <th key={k} scope="col">{t(k)}</th>)}</tr></thead>
            <tbody>
              {past.map(r => {
                const decided = [...r.steps].reverse().find(s => s.decidedAt) ?? r.steps[r.steps.length - 1];
                return (
                  <tr key={r.id} data-request-id={r.id} data-status={r.status}>
                    <td>{statusText(model, r.status)}</td><td>{actionLabel(r.actionKey)}</td>
                    <td>{personText(r.requester, r.requesterName)}</td><td>{decided ? personText(decided.approver, decided.approverName) : ''}</td>
                    <td>{timeText(model.locale, r.closedAt, display)}</td><td>{decided?.comment ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
