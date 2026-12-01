// Reading approvals (F5-3): a record's approval panel, my approval box, one request. Every item is shown only while the
// caller can read its record now (object grant, row access, company), so losing access hides the request too.
import { REQUEST_STATUSES, matchesPredicate } from '@dio-crm/engine';
import type { ApprovalStep, RecordValue, RequestStatus } from '@dio-crm/engine';
import type { ApprovalBox, StoredApproval } from '../../database/crm-approvals';
import { tableOf } from '../../database/crm-obj-names';
import { readRequest, readsRecord } from './engine-approval-decide';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError, pageOf } from './engine-records';
import { NamedApprovalView, withNames } from './engine-people';

/** What leaves the API of a request: no route internals, no roles or token of the requester. */
export interface ApprovalView {
  id: string; objectKey: string; recordId: string; actionKey: string; fromState: string | null; toState: string | null;
  inputs: Record<string, RecordValue>; status: RequestStatus; requester: string; requestedAt: string; currentStep: number;
  closedAt: string | null; closedBy: string | null; steps: ApprovalStep[];
}
export const approvalView = (r: StoredApproval): ApprovalView => ({
  id: r.id, objectKey: r.objectKey, recordId: String(r.recordId), actionKey: r.actionKey, fromState: r.fromState, toState: r.toState, inputs: r.inputs,
  status: r.status, requester: r.requester, requestedAt: r.requestedAt, currentStep: r.currentStep, closedAt: r.closedAt ?? null, closedBy: r.closedBy ?? null, steps: r.steps,
});
const ID = /^[1-9][0-9]{0,14}$/;
export const BOX_PAGE_MAX = 50;

/** The requests of one record the caller can read, newest first. */
export async function recordApprovals(records: EngineRecords, caller: Caller, objectKey: string, rawId: string): Promise<{ id: string; items: NamedApprovalView[] }> {
  if (!ID.test(rawId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  const o = await records.open(caller, objectKey);
  const row = await records.store.get(o.shape, o.scope, o.predicate, Number(rawId));
  if (!row || !matchesPredicate(o.predicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
  if (!records.store.transact) return { id: row.id, items: [] };
  const list = await records.store.transact(records.now(), tx => tx.approvals.listForRecord(o.scope, tableOf(o.shape), Number(rawId)));
  return { id: row.id, items: await withNames(records, caller.companyId, list.map(approvalView)) };
}

/** My approval box: `todo` what waits for my decision, `mine` what I asked. Items whose record I cannot read now are left out. */
export async function approvalBox(records: EngineRecords, caller: Caller, query: Record<string, unknown>): Promise<{ box: ApprovalBox; items: NamedApprovalView[]; limit: number; offset: number }> {
  const box = query.box ?? 'todo';
  if (box !== 'todo' && box !== 'mine') throw new EngineApiError(400, 'BAD_BOX');
  const status = query.status;
  if (status !== undefined && !(REQUEST_STATUSES as readonly unknown[]).includes(status)) throw new EngineApiError(400, 'BAD_STATUS');
  const page = pageOf(query);
  if (page.limit > BOX_PAGE_MAX) throw new EngineApiError(400, 'BAD_PAGE');
  if (!records.store.transact) return { box, items: [], ...page };
  const scope = { companyId: caller.companyId, actor: caller.actor.userId };
  const list = await records.store.transact(records.now(), tx => tx.approvals.list(scope, { box, user: caller.actor.userId, status: status as RequestStatus | undefined, ...page }));
  const items: ApprovalView[] = [];
  for (const r of list) if (await readsRecord(records, caller, r)) items.push(approvalView(r));
  return { box, items: await withNames(records, caller.companyId, items), ...page };
}

/** One request, for a caller who can read its record now. */
export async function oneApproval(records: EngineRecords, caller: Caller, rawId: string): Promise<NamedApprovalView> {
  const r = await readRequest(records, caller, rawId);
  if (!(await readsRecord(records, caller, r))) throw new EngineApiError(404, 'APPROVAL_NOT_FOUND');
  return (await withNames(records, caller.companyId, [approvalView(r)]))[0];
}
