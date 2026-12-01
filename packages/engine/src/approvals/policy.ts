// Which approval policy an action takes (F5-2, docs/framework/design/F5-approval.md). Pure; the values are the locked record's.
import type { ApprovalPolicy, ApprovalRoute, ObjectApproval } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import { conditionHolds } from '../records/actions';

export interface PolicyPick { policy: ApprovalPolicy; route: ApprovalRoute }

/** The object's approval settings (approval.json), or undefined when it has none: then nothing needs approval (ADR 0004). */
export function objectApproval(model: RuntimeModel, objectKey: string): ObjectApproval | undefined {
  return model.object(objectKey)?.approval;
}

/** The policies attached to one action, in the order they are tried: highest priority first, then by id (B04 forbids ties). */
export function policiesFor(approval: ObjectApproval | undefined, actionKey: string): ApprovalPolicy[] {
  const list = (approval?.policies ?? []).filter(p => p.actionKeys.includes(actionKey));
  return list.sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Whether any policy is attached to the action at all, whatever the record holds. */
export function actionHasApproval(approval: ObjectApproval | undefined, actionKey: string): boolean {
  return policiesFor(approval, actionKey).length > 0;
}

/**
 * The policy whose condition holds on the record, the highest priority winning, with its route. Undefined: the action runs
 * at once, as before F5. A winning policy whose route is missing (B02 at load time) is not skipped: it is a pick without a
 * route, which the caller must refuse (fails closed rather than running without approval).
 */
export function pickPolicy(approval: ObjectApproval | undefined, actionKey: string, values: Readonly<Record<string, unknown>>):
  PolicyPick | { policy: ApprovalPolicy; route: undefined } | undefined {
  const policy = policiesFor(approval, actionKey).find(p => conditionHolds(p.condition, values));
  if (!policy) return undefined;
  return { policy, route: approval!.routes.find(r => r.key === policy.routeKey) };
}

/** The steps of a route in the order they run (smallest `order` first). */
export function routeSteps(route: ApprovalRoute): ApprovalRoute['steps'] {
  return [...route.steps].sort((a, b) => a.order - b.order);
}
