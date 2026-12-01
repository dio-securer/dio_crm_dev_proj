// Approval of an engine action, the request side (F5-3, docs/framework/design/F5-approval.md). A record with a PENDING
// request is locked: every write path checks it after it has locked the record row (lock order: record, then request).
// An action whose policy holds does not change the record: one request row and its steps are written instead.
import { newRequestState, orgChartFromMetadata, readableValues, resolveApprovers } from '@dio-crm/engine';
import type { OrgChart, PolicyPick, RuntimeModel, Transition } from '@dio-crm/engine';
import type { ObjectShape } from '../../database/crm-obj-names';
import { tableOf } from '../../database/crm-obj-names';
import type { RecordScope } from '../../database/crm-obj-sql';
import type { RecordTx, StoredRecord } from '../../database/crm-obj-store';
import type { ActionAnswer, PreparedAction } from './engine-action-steps';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export interface ApprovalAnswer { requestId: string; status: 'PENDING'; approver: string }

/**
 * 409 APPROVAL_PENDING when the locked record has an open request. Looked up for every object, whatever its approval settings
 * say now: a request opened before the settings were removed or changed keeps its record locked until it is decided or withdrawn.
 */
export async function assertNotPending(shape: ObjectShape, scope: RecordScope, tx: RecordTx, id: number): Promise<void> {
  if (await tx.approvals.pendingFor(scope, tableOf(shape), id)) throw new EngineApiError(409, 'APPROVAL_PENDING');
}

/** The chart approvers come from: the company's last approved ERP chart, else the metadata chart (as row access, F3-2). */
export async function approvalChart(records: EngineRecords, model: RuntimeModel, companyId: number): Promise<OrgChart | undefined> {
  return (await records.charts?.approved(companyId)) ?? orgChartFromMetadata(model.bundle, companyId);
}

/**
 * Writes the request for the action `p` on the locked row `before`: approvers fixed now from `chart`, the checked inputs,
 * the requester's roles and token. The record is answered unchanged, with the request.
 */
export async function requestApproval(p: PreparedAction, given: Caller, tx: RecordTx, before: StoredRecord, transition: Transition | undefined,
  pick: PolicyPick, chart: OrgChart | undefined): Promise<ActionAnswer & { approval: ApprovalAnswer }> {
  const requester = p.self.caller.actor.userId;
  const resolved = resolveApprovers(chart, requester, pick.route);
  // Why (resolved.reason) is not told: it would describe the org chart. Nothing is written.
  if (!resolved.ok) throw new EngineApiError(409, 'APPROVER_NOT_FOUND');
  const state = newRequestState(requester, resolved.steps);
  const route = { key: pick.route.key, steps: resolved.steps.map(s => ({ stepNo: s.stepNo, stepKey: s.stepKey, approver: s.approver, unitId: s.unitId })) };
  const from = before.values.status, to = transition?.to;
  const made = await tx.approvals.create(p.self.scope, {
    objectKey: p.objectKey, recordTable: tableOf(p.self.shape), recordId: Number(before.id), actionKey: p.action.key,
    fromState: typeof from === 'string' ? from : null, toState: to ?? null, inputs: p.inputs, policyId: pick.policy.id, route,
    requesterRoles: [...(given.actor.roles ?? [])], requesterToken: { userId: given.actor.userId, permissions: [...given.actor.permissions], unitIds: [...(given.actor.unitIds ?? [])] },
    versionId: p.self.current.versionId, state,
  });
  return { id: before.id, values: readableValues(before.values, p.self.access), created: {}, approval: { requestId: made.id, status: 'PENDING', approver: state.steps[0].approver } };
}
