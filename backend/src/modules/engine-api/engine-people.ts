// People's names in approval and notification answers (F5-3/F5-4): crm_user.user_name by public id (crm-people.ts), the
// id itself when there is no name. A failed lookup shows ids rather than failing the answer: names are only for display.
import { userKey } from '@dio-crm/engine';
import type { ApprovalView } from './engine-approval-read';
import type { EngineRecords } from './engine-records';

export type NameOf = (id: string) => string;

export async function namesFor(records: EngineRecords, companyId: number, ids: readonly (string | null | undefined)[]): Promise<NameOf> {
  const wanted = ids.filter((id): id is string => !!id);
  const found = records.people && wanted.length ? await records.people.names(companyId, wanted).catch(() => new Map<string, string>()) : new Map<string, string>();
  return id => found.get(userKey(id)) ?? id;
}

export interface NamedApprovalView extends ApprovalView {
  requesterName: string;
  steps: (ApprovalView['steps'][number] & { approverName: string })[];
}

/** The views with the requester's and every approver's name. */
export async function withNames(records: EngineRecords, companyId: number, views: readonly ApprovalView[]): Promise<NamedApprovalView[]> {
  const name = await namesFor(records, companyId, views.flatMap(v => [v.requester, ...v.steps.map(s => s.approver)]));
  return views.map(v => ({ ...v, requesterName: name(v.requester), steps: v.steps.map(s => ({ ...s, approverName: name(s.approver) })) }));
}
