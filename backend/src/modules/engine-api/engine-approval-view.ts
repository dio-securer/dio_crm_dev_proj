// What one reader sees of an approval request (F5-3): no route internals, no roles or token of the requester, and only
// what the reader may read of the record now. The from/to states are shown only to a reader who may read the status
// field (as {state} in notifications, F5-4); an input only when every field the action copies it into is readable.
// A reader whose access cannot be established sees neither (fail closed).
import { fieldAccessOf } from '@dio-crm/engine';
import type { ApprovalStep, FieldAccessOf, RecordValue, RequestStatus, RuntimeModel } from '@dio-crm/engine';
import type { ActionValueSource } from '@dio-crm/contracts/metadata';
import type { StoredApproval } from '../../database/crm-approvals';
import type { EngineRecords } from './engine-records';

export interface ApprovalView {
  id: string; objectKey: string; recordId: string; actionKey: string; fromState: string | null; toState: string | null;
  inputs: Record<string, RecordValue>; status: RequestStatus; requester: string; requestedAt: string; currentStep: number;
  closedAt: string | null; closedBy: string | null; steps: ApprovalStep[];
}
/** The reader's model and grants (an opened object: records.open(...)). Undefined: nothing of the record is shown. */
export type ApprovalReader = Pick<Awaited<ReturnType<EngineRecords['open']>>, 'current' | 'caller'> | undefined;

const inputsOf = (v: ActionValueSource | undefined): string[] => (v?.from === 'input' ? [v.input, ...inputsOf(v.otherwise)] : []);

/** Whether the reader may read every field the request's action copies `input` into (a field of this or a created object). */
function inputReadable(model: RuntimeModel, r: StoredApproval, input: string, own: FieldAccessOf | undefined, grants: Parameters<typeof fieldAccessOf>[0]): boolean {
  const action = model.object(r.objectKey)?.actions?.actions.find(a => a.key === r.actionKey);
  if (!action) return !grants;
  for (const step of action.steps ?? []) {
    const object = step.kind === 'create' ? step.object : r.objectKey;
    const access = step.kind === 'create' ? fieldAccessOf(grants, step.object) : own;
    for (const [field, source] of Object.entries(step.values)) {
      if (!inputsOf(source).includes(input) || !access) continue;
      if (!access(model.field(object, field)?.key ?? field).read) return false;
    }
  }
  return true;
}

export function approvalView(r: StoredApproval, reader: ApprovalReader): ApprovalView {
  const base = { id: r.id, objectKey: r.objectKey, recordId: String(r.recordId), actionKey: r.actionKey, status: r.status, requester: r.requester, requestedAt: r.requestedAt,
    currentStep: r.currentStep, closedAt: r.closedAt ?? null, closedBy: r.closedBy ?? null, steps: r.steps };
  if (!reader) return { ...base, fromState: null, toState: null, inputs: {} };
  const model = reader.current.model, grants = reader.caller.actor.grants, own = fieldAccessOf(grants, r.objectKey);
  const status = model.field(r.objectKey, 'status')?.key ?? 'status';
  const states = !own || own(status).read;
  const inputs = Object.fromEntries(Object.entries(r.inputs).filter(([k]) => inputReadable(model, r, k, own, grants)));
  return { ...base, fromState: states ? r.fromState : null, toState: states ? r.toState : null, inputs };
}
