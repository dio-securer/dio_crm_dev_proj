// Writing in-app notifications (F5-4, docs/framework/design/F5-approval.md), in the same transaction as the event they tell
// of: when the event rolls back, so do they. Who gets one is the engine's rule (notificationsFor): only events listed in
// notifications.json, never the person who acted, one notice per person per event. Row access is applied when they are read.
import { notificationsFor, recordOwnerField } from '@dio-crm/engine';
import type { NotificationEvent } from '@dio-crm/contracts/metadata';
import type { NotificationPeople, RecordValue, RuntimeModel } from '@dio-crm/engine';
import type { ObjectShape } from '../../database/crm-obj-names';
import { tableOf } from '../../database/crm-obj-names';
import type { RecordTx } from '../../database/crm-obj-store';

export interface NotifyEvent {
  model: RuntimeModel; objectKey: string; shape: ObjectShape; recordId: number; requestId?: number;
  /** Who acted (never notified) and in which company. */
  companyId: number; actor: string;
  events: readonly NotificationEvent[]; people: Omit<NotificationPeople, 'actor'>;
  /** The action key and the target state code; texts are made from them when read. */
  action: string; state: string | null;
}

/** The record owner: the value of the first `own` rule's field, when it is text. */
export function ownerOf(model: RuntimeModel, objectKey: string, values: Readonly<Record<string, RecordValue>>): string | undefined {
  const field = recordOwnerField(model.object(objectKey));
  const v = field ? values[field] : undefined;
  return typeof v === 'string' && v.trim() ? v : undefined;
}

export async function notify(tx: RecordTx, e: NotifyEvent): Promise<void> {
  const list = notificationsFor(e.model.bundle, e.events, { ...e.people, actor: e.actor });
  if (!list.length) return;
  await tx.notifications.write({ companyId: e.companyId, actor: e.actor }, list.map(n => ({
    recipient: n.recipient, eventKey: n.eventKey, objectKey: e.objectKey, recordTable: tableOf(e.shape), recordId: e.recordId,
    ...(e.requestId !== undefined ? { requestId: e.requestId } : {}), params: { action: e.action, ...(e.state ? { state: e.state } : {}) },
  })));
}
