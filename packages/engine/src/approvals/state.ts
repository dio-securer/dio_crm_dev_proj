// Request and step state rules of an approval (F5-2). Pure: the caller loads the request under lock, applies one decision
// here and writes back what comes out, in the same transaction. The record itself never changes here.
import type { ResolvedStep } from './approvers';
import { sameUser, userKey } from './approvers';

export const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const STEP_STATUSES = ['WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type RequestStatus = typeof REQUEST_STATUSES[number];
export type StepStatus = typeof STEP_STATUSES[number];
/** A reason or comment is at most this long after trimming; a reject reason needs at least one character. */
export const DECISION_TEXT_MAX = 500;

export interface ApprovalStep { stepNo: number; stepKey: string; approver: string; status: StepStatus; decidedAt?: string; comment?: string }
export interface ApprovalState { status: RequestStatus; currentStep: number; requester: string; steps: ApprovalStep[]; closedAt?: string; closedBy?: string }

export type DecisionKind = 'approve' | 'reject' | 'cancel';
export interface Decision { kind: DecisionKind; by: string; at: string; text?: unknown }
export type DecisionError = 'APPROVAL_NOT_PENDING' | 'NOT_APPROVER' | 'SELF_APPROVAL' | 'NOT_REQUESTER' | 'INVALID_DECISION_INPUT';
/**
 * ADVANCED: a step was approved and the next one is now pending. APPROVED: the last step was approved; the caller runs the
 * transition as the requester (and rolls everything back if that fails). REJECTED / CANCELLED: closed, the record unlocks.
 */
export type DecisionOutcome = 'ADVANCED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type DecisionResult = { ok: true; state: ApprovalState; outcome: DecisionOutcome; step?: ApprovalStep } | { ok: false; error: DecisionError };

/** A new request: the first step pending, the rest waiting. The approvers come from resolveApprovers. */
export function newRequestState(requester: string, resolved: readonly ResolvedStep[]): ApprovalState {
  const steps = resolved.map((s, i): ApprovalStep => ({ stepNo: i + 1, stepKey: s.stepKey, approver: userKey(s.approver), status: i === 0 ? 'PENDING' : 'WAITING' }));
  return { status: 'PENDING', currentStep: 1, requester: userKey(requester), steps };
}

/** The pending step of a pending request, or undefined. */
export function currentStep(state: ApprovalState): ApprovalStep | undefined {
  if (state.status !== 'PENDING') return undefined;
  const step = state.steps.find(s => s.stepNo === state.currentStep);
  return step?.status === 'PENDING' ? step : undefined;
}

/** The trimmed text, or an error when it is required and missing, or too long, or not text. */
function decisionText(raw: unknown, required: boolean): { ok: true; text?: string } | { ok: false } {
  if (raw === undefined || raw === null) return required ? { ok: false } : { ok: true };
  if (typeof raw !== 'string') return { ok: false };
  const text = raw.trim();
  if (text.length > DECISION_TEXT_MAX || (required && !text.length)) return { ok: false };
  return { ok: true, ...(text.length ? { text } : {}) };
}

/**
 * One decision on a request. Approve and reject: only the approver of the pending step, never the requester (SELF_APPROVAL,
 * checked again even though resolveApprovers never picks the requester). Reject needs a reason. Cancel: only the requester.
 * Anything on a request that is no longer pending is APPROVAL_NOT_PENDING (a second approve, approve after cancel).
 */
export function applyDecision(state: ApprovalState, d: Decision): DecisionResult {
  const step = currentStep(state);
  if (!step) return { ok: false, error: 'APPROVAL_NOT_PENDING' };
  const text = decisionText(d.text, d.kind === 'reject');
  if (d.kind === 'cancel') {
    if (!sameUser(d.by, state.requester)) return { ok: false, error: 'NOT_REQUESTER' };
    if (!text.ok) return { ok: false, error: 'INVALID_DECISION_INPUT' };
    const steps = state.steps.map(s => (s.status === 'PENDING' || s.status === 'WAITING' ? { ...s, status: 'CANCELLED' as const } : s));
    return { ok: true, outcome: 'CANCELLED', state: { ...state, status: 'CANCELLED', steps, closedAt: d.at, closedBy: userKey(d.by) } };
  }
  if (sameUser(d.by, state.requester)) return { ok: false, error: 'SELF_APPROVAL' };
  if (!sameUser(d.by, step.approver)) return { ok: false, error: 'NOT_APPROVER' };
  if (!text.ok) return { ok: false, error: 'INVALID_DECISION_INPUT' };
  const decided: ApprovalStep = { ...step, status: d.kind === 'approve' ? 'APPROVED' : 'REJECTED', decidedAt: d.at, ...(text.text ? { comment: text.text } : {}) };
  const replace = (s: ApprovalStep) => (s.stepNo === step.stepNo ? decided : s);
  if (d.kind === 'reject') {
    const steps = state.steps.map(replace).map(s => (s.status === 'WAITING' ? { ...s, status: 'CANCELLED' as const } : s));
    return { ok: true, outcome: 'REJECTED', step: decided, state: { ...state, status: 'REJECTED', steps, closedAt: d.at, closedBy: userKey(d.by) } };
  }
  const next = state.steps.find(s => s.stepNo === step.stepNo + 1);
  if (!next) {
    return { ok: true, outcome: 'APPROVED', step: decided, state: { ...state, status: 'APPROVED', steps: state.steps.map(replace), closedAt: d.at, closedBy: userKey(d.by) } };
  }
  const steps = state.steps.map(replace).map(s => (s.stepNo === next.stepNo ? { ...s, status: 'PENDING' as const } : s));
  return { ok: true, outcome: 'ADVANCED', step: decided, state: { ...state, currentStep: next.stepNo, steps } };
}
