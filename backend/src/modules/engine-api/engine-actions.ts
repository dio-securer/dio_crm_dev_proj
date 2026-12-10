// Engine actions on records (F3-6, docs/framework/design/F3-conversion.md). The action runs only for an actor who has
// its permission (a permission set's `actions` grant; without security settings, the token's permission), may read and
// edit the record, and may create every object a step creates. All steps run in one transaction: the record is read
// with an update lock and the action's condition is checked again there, so the same action cannot run twice at once.
// Under an active workflow (F4-2) the transition (from-state and guard) is checked there too, after the lock.
// F5-3: a record with an open approval request is locked (409 APPROVAL_PENDING); an action whose approval policy holds on
// the locked row writes a request instead of running (engine-approval-request.ts) and the record stays as it is.
// F5-4: the request tells its approver, a transition the record owner (engine-notify.ts), in the same transaction.
import { actionAvailable, actionOffBy, conditionHolds, engineAction, rulesOf, matchesPredicate, objectApproval, pickPolicy, transitionFor, userKey } from '@dio-crm/engine';
import { tableOf } from '../../database/crm-obj-names';
import { StaleVersionError } from '../../database/crm-meta-published';
import { ActionAnswer, prepareAction, runActionSteps } from './engine-action-steps';
import { ApprovalAnswer, approvalChart, assertNotPending, requestApproval } from './engine-approval-request';
import { notify, ownerOf } from './engine-notify';
import { namesFor } from './engine-people';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export type { ActionAnswer };
export const staleToHttp = (error: unknown): never => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; };

export async function runEngineAction(records: EngineRecords, caller: Caller, objectKey: string, id: number, actionKey: string, body: unknown): Promise<ActionAnswer & { approval?: ApprovalAnswer }> {
  const p = await prepareAction(records, caller, objectKey, actionKey, body);
  const { self, action } = p;
  const approval = objectApproval(self.current.model, objectKey);
  const chart = approval ? await approvalChart(records, self.current.model, caller.companyId) : undefined;
  return records.store.transact!(records.now(), async tx => {
    const before = await tx.getForUpdate(self.shape, self.scope, self.predicate, id);
    if (!before || !matchesPredicate(self.predicate, before.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    await assertNotPending(self.shape, self.scope, tx, id);
    if (!conditionHolds(action.condition, before.values)) throw new EngineApiError(409, 'ACTION_CONDITION');
    // F7: an ACTION rule that holds on the locked row turns the action off.
    const off = actionOffBy(rulesOf(self.current.model, objectKey), action.key, before.values);
    if (off.length) throw new EngineApiError(409, 'RULE_ACTION_OFF', off.map(o => ({ code: 'RULE_ACTION_OFF', rule: o.rule })));
    // An active workflow (F4-2): the action must sit on a transition from the locked row's state whose guard holds.
    const flow = transitionFor(self.current.model, objectKey, action, before.values);
    if (!flow.ok) throw new EngineApiError(400, flow.code);
    const pick = pickPolicy(approval, action.key, before.values);
    const event = { model: self.current.model, objectKey, shape: self.shape, recordId: id, companyId: caller.companyId, actor: self.caller.actor.userId, action: action.key, state: flow.transition?.to ?? null };
    if (!pick) {
      const ran = await runActionSteps(p, tx, before, flow.transition);
      // F5-4: a transition tells the record owner (not when the owner did it).
      if (flow.transition) await notify(tx, { ...event, events: ['RECORD_STATE_CHANGED'], people: { owner: ownerOf(self.current.model, objectKey, before.values) } });
      return ran;
    }
    // A winning policy without its route (B02 at load time) fails closed: never run without the approval it asks for.
    if (!pick.route) throw new EngineApiError(409, 'APPROVER_NOT_FOUND');
    await runActionSteps(p, tx, before, flow.transition, true);
    const asked = await requestApproval(p, caller, tx, before, flow.transition, { policy: pick.policy, route: pick.route }, chart);
    await notify(tx, { ...event, requestId: Number(asked.approval.requestId), events: ['APPROVAL_REQUESTED'], people: { approver: asked.approval.approver } });
    return asked;
  }, self.current.check).catch(staleToHttp);
}

export interface PendingInfo { requestId: string; actionKey: string; requester: string; requesterName: string; approver: string; approverName: string; requestedAt: string; isApprover: boolean; isRequester: boolean }

/**
 * The engine actions the caller may run on a record now (F4-4): the actions the screen offers them (permission, feature),
 * on a record they can see and edit, whose condition holds and, under an active workflow, whose transition starts at the
 * record's state. The run checks everything again; this list only decides which buttons the screen shows.
 * F5-3: `approvalActions` are those of `actions` that would go to approval now; a record with an open request has no
 * actions and its request as `pending`.
 */
export async function availableEngineActions(records: EngineRecords, caller: Caller, objectKey: string, id: number):
  Promise<{ id: string; actions: string[]; approvalActions: string[]; pending: PendingInfo | null; ruleOff?: { action: string; rules: string[] }[] }> {
  const { current, shape, scope, predicate } = await records.open(caller, objectKey);
  const row = await records.store.get(shape, scope, predicate, id);
  if (!row || !matchesPredicate(predicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  const approval = objectApproval(current.model, objectKey);
  // An open request is shown (and locks) whatever the approval settings say now (F5-3).
  const open = records.store.transact ? await records.store.transact(records.now(), tx => tx.approvals.pendingFor(scope, tableOf(shape), id)) : undefined;
  if (open) {
    const step = open.steps.find(s => s.stepNo === open.currentStep);
    const me = userKey(caller.actor.userId);
    const name = await namesFor(records, caller.companyId, [open.requester, step?.approver]);
    const pending = { requestId: open.id, actionKey: open.actionKey, requester: open.requester, requesterName: name(open.requester), approver: step?.approver ?? '', approverName: step ? name(step.approver) : '', requestedAt: open.requestedAt,
      isApprover: step?.approver === me, isRequester: open.requester === me };
    return { id: row.id, actions: [], approvalActions: [], pending };
  }
  // F15-3: a row seen only through read-only rules offers no actions (the run would not find it).
  const editable = await records.open(caller, objectKey, 'edit').then(o => matchesPredicate(o.predicate, row.values), () => false);
  if (!editable) return { id: row.id, actions: [], approvalActions: [], pending: null };
  const offered = (await records.ui(caller, objectKey, 'en-US')).actions.map(a => a.key);
  const possible = offered.filter(key => { const a = engineAction(current.model, objectKey, key); return !!a && actionAvailable(current.model, objectKey, a, row.values); });
  // F7: actions an ACTION rule turns off are not runnable; the screen shows them off with the rule's message.
  const rules = rulesOf(current.model, objectKey);
  const ruleOff = possible.map(action => ({ action, rules: actionOffBy(rules, action, row.values).map(o => o.rule) })).filter(o => o.rules.length);
  const actions = possible.filter(key => !ruleOff.some(o => o.action === key));
  return { id: row.id, actions, approvalActions: actions.filter(key => !!pickPolicy(approval, key, row.values)), pending: null, ruleOff };
}
