// Approve, reject and cancel an approval request (F5-3, docs/framework/design/F5-approval.md). Before the transaction: the
// request is read and the caller's part in it checked; at the last approval the requester is rebuilt (id, roles and token
// stored with the request; grants and org chart from the settings published now) and the action prepared as them.
// In the transaction the record is locked first, then the request (the one order every approval path takes), and all is
// checked again. Anything that no longer holds is 409 with its code and nothing is written; the request stays PENDING.
import { applyDecision, conditionHolds, matchesPredicate, readableValues, transitionFor, userKey } from '@dio-crm/engine';
import type { DecisionError, DecisionKind, DecisionOutcome, RecordValue } from '@dio-crm/engine';
import type { StoredApproval } from '../../database/crm-approvals';
import { tableOf } from '../../database/crm-obj-names';
import { prepareAction, runActionSteps } from './engine-action-steps';
import type { PreparedAction } from './engine-action-steps';
import { staleToHttp } from './engine-actions';
import { approvalView } from './engine-approval-read';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { NotifyEvent, notify, ownerOf } from './engine-notify';
import { NamedApprovalView, withNames } from './engine-people';

const ID = /^[1-9][0-9]{0,17}$/;
const DECISION_STATUS: Record<DecisionError, number> = { APPROVAL_NOT_PENDING: 409, NOT_APPROVER: 403, SELF_APPROVAL: 403, NOT_REQUESTER: 403, INVALID_DECISION_INPUT: 400 };
/** The codes the last approval answers with 409 when the action no longer holds (the request stays open). */
const RECHECK = new Set(['ACTION_CONDITION', 'TRANSITION_NOT_ALLOWED', 'ACTION_DENIED', 'ACCESS_DENIED', 'ACTION_DISABLED', 'ACTION_NOT_FOUND', 'OBJECT_ACCESS_DENIED', 'ACCESS_TOO_WIDE']);
const recheck = (error: unknown): never => {
  if (error instanceof EngineApiError && error.status !== 409 && RECHECK.has(error.code)) throw new EngineApiError(409, error.code, error.errors);
  throw error;
};

export interface DecisionAnswer { request: NamedApprovalView; record?: { id: string; values: Record<string, unknown> } }

/** The text of a decision: `comment` to approve, `reason` to reject or cancel. Any other body is refused. */
function textOf(kind: DecisionKind, body: unknown): unknown {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== 'object' || Array.isArray(body)) throw new EngineApiError(400, 'INVALID_DECISION_INPUT');
  const allowed = kind === 'approve' ? 'comment' : 'reason';
  if (Object.keys(body).some(k => k !== allowed)) throw new EngineApiError(400, 'INVALID_DECISION_INPUT');
  return (body as Record<string, unknown>)[allowed];
}

/** The request as the caller may see it: 404 for anyone who is neither its requester, one of its approvers, nor a reader of its record. */
export async function readRequest(records: EngineRecords, caller: Caller, rawId: string): Promise<StoredApproval> {
  if (!ID.test(rawId) || !records.store.transact) throw new EngineApiError(404, 'APPROVAL_NOT_FOUND');
  const scope = { companyId: caller.companyId, actor: caller.actor.userId };
  const found = await records.store.transact(records.now(), tx => tx.approvals.get(scope, Number(rawId)));
  if (!found) throw new EngineApiError(404, 'APPROVAL_NOT_FOUND');
  return found;
}

/** The opened object when the caller can read the request's record now (object grant, row access, company), else undefined. */
export async function readsRecord(records: EngineRecords, caller: Caller, r: StoredApproval) {
  try {
    const o = await records.open(caller, r.objectKey);
    if (tableOf(o.shape) !== r.recordTable) return undefined;
    const row = await records.store.get(o.shape, o.scope, o.predicate, r.recordId);
    return row && matchesPredicate(o.predicate, row.values) ? o : undefined;
  } catch { return undefined; }
}

/**
 * F5-4: who hears of a decision. ADVANCED: the next approver. APPROVED: the requester, then the record owner of the
 * transition (once per person). REJECTED: the requester. CANCELLED: the approver of the step that was open.
 */
function decisionNotice(outcome: DecisionOutcome, after: StoredApproval, values: Record<string, RecordValue>, prepared?: PreparedAction): Pick<NotifyEvent, 'events' | 'people'> {
  const at = (n: number) => after.steps.find(s => s.stepNo === n)?.approver;
  if (outcome === 'ADVANCED') return { events: ['APPROVAL_REQUESTED'], people: { approver: at(after.currentStep) } };
  if (outcome === 'APPROVED') return { events: ['APPROVAL_APPROVED', 'RECORD_STATE_CHANGED'], people: { requester: after.requesterToken.userId, owner: prepared ? ownerOf(prepared.self.current.model, after.objectKey, values) : undefined } };
  if (outcome === 'REJECTED') return { events: ['APPROVAL_REJECTED'], people: { requester: after.requesterToken.userId } };
  return { events: ['APPROVAL_CANCELLED'], people: { approver: at(after.currentStep) } };
}

export async function decideApproval(records: EngineRecords, caller: Caller, rawId: string, kind: DecisionKind, body: unknown): Promise<DecisionAnswer> {
  const text = textOf(kind, body);
  const request = await readRequest(records, caller, rawId);
  const me = userKey(caller.actor.userId);
  const involved = request.requester === me || request.steps.some(s => s.approver === me);
  if (!involved && !(await readsRecord(records, caller, request))) throw new EngineApiError(404, 'APPROVAL_NOT_FOUND');
  if (kind === 'cancel' && request.requester !== me) throw new EngineApiError(403, 'NOT_REQUESTER');
  if (kind !== 'cancel' && request.requester === me) throw new EngineApiError(403, 'SELF_APPROVAL');
  if (request.status !== 'PENDING') throw new EngineApiError(409, 'APPROVAL_NOT_PENDING');
  const step = request.steps.find(s => s.stepNo === request.currentStep);
  if (kind !== 'cancel' && step?.approver !== me) throw new EngineApiError(403, 'NOT_APPROVER');
  // The approver must be able to read the record; the requester cancels even after losing it (the row is locked, not read).
  const decider = kind === 'cancel' ? undefined : await records.open(caller, request.objectKey).catch(() => { throw new EngineApiError(409, 'ACTION_DENIED'); });
  const { current, shape } = decider ?? await records.shapeOf(request.objectKey);
  // What the answer may show of the record: the decider's access; a withdrawing requester's, if they can still open it.
  const reader = decider ?? await records.open(caller, request.objectKey).catch(() => undefined);
  if (tableOf(shape) !== request.recordTable) throw new EngineApiError(409, 'APPROVAL_NOT_PENDING');
  const last = kind === 'approve' && !request.steps.some(s => s.stepNo > request.currentStep);
  const t = request.requesterToken;
  const requester: Caller = { companyId: caller.companyId, actor: { userId: t.userId, permissions: t.permissions, roles: request.requesterRoles, unitIds: t.unitIds, memberIds: [] } };
  const prepared: PreparedAction | undefined = last ? await prepareAction(records, requester, request.objectKey, request.actionKey, request.inputs).catch(recheck) : undefined;
  const scope = prepared?.self.scope ?? { companyId: caller.companyId, actor: caller.actor.userId };
  const check = prepared?.self.current.check ?? current.check;

  return records.store.transact!(records.now(), async tx => {
    const row = await tx.getForUpdate(shape, scope, { kind: 'all' }, request.recordId);
    if (!row) throw new EngineApiError(409, 'APPROVAL_NOT_PENDING');
    const locked = await tx.approvals.getForUpdate(scope, Number(request.id));
    if (!locked) throw new EngineApiError(404, 'APPROVAL_NOT_FOUND');
    const decided = applyDecision(locked, { kind, by: caller.actor.userId, at: records.now().toISOString(), text });
    if (!decided.ok) throw new EngineApiError(DECISION_STATUS[decided.error], decided.error);
    if (decider && !matchesPredicate(decider.predicate, row.values)) throw new EngineApiError(409, 'ACTION_DENIED');
    let record: DecisionAnswer['record'];
    // The last approval was prepared from the request read before the lock; a request that ends otherwise closes nothing.
    if (decided.outcome === 'APPROVED' && !prepared) throw new EngineApiError(409, 'APPROVAL_NOT_PENDING');
    if (decided.outcome === 'APPROVED' && prepared) {
      const self = prepared.self;
      if (!conditionHolds(prepared.action.condition, row.values)) throw new EngineApiError(409, 'ACTION_CONDITION');
      const flow = transitionFor(self.current.model, request.objectKey, prepared.action, row.values);
      if (!flow.ok || (row.values.status ?? null) !== request.fromState) throw new EngineApiError(409, 'TRANSITION_NOT_ALLOWED');
      if (!matchesPredicate(self.predicate, row.values)) throw new EngineApiError(409, 'ACTION_DENIED');
      const ran = await runActionSteps(prepared, tx, row, flow.transition).catch(recheck);
      record = { id: ran.id, values: readableValues(ran.values, decider?.access) };
    }
    const saved = await tx.approvals.save(scope, locked, decided.state);
    await notify(tx, { model: (prepared?.self ?? decider ?? { current }).current.model, objectKey: request.objectKey, shape, recordId: request.recordId, requestId: Number(request.id),
      companyId: caller.companyId, actor: caller.actor.userId, action: request.actionKey, state: request.toState, ...decisionNotice(decided.outcome, saved, row.values, prepared) });
    return { request: approvalView(saved, reader), ...(record ? { record } : {}) };
  }, check).catch(staleToHttp).then(async a => ({ ...a, request: (await withNames(records, caller.companyId, [a.request]))[0] }));
}
