// Who gets an in-app notification and how its text is filled (F5-2). Pure. Writing happens in the same transaction as the
// event (backend); reading filters by the reader's row access at that time (F5-4), so here only the recipients are chosen.
import type { MetadataBundle, NotificationEvent, ObjectBundle } from '@dio-crm/contracts/metadata';
import { NOTIFICATION_CHANNEL, NOTIFICATION_EVENTS } from '@dio-crm/contracts/metadata';
import { userKey } from './approvers';

/** The people of one occurrence (a request, a decision, a transition). Ids in any case; empty means nobody. */
export interface NotificationPeople { actor: string; requester?: string; approver?: string; owner?: string }
export interface NotificationToSend { eventKey: NotificationEvent; recipient: string; templateKey: string }

/** The record owner field: the ownerField of the first `own` rule of access.json. Without one there is no owner notice. */
export function recordOwnerField(ob: ObjectBundle | undefined): string | undefined {
  const rule = ob?.access?.rules.find(r => r.kind === 'own');
  return rule && rule.kind === 'own' ? rule.ownerField : undefined;
}

const personOf = (selector: string, people: NotificationPeople): string | undefined =>
  selector === 'APPROVER' ? people.approver : selector === 'REQUESTER' ? people.requester : selector === 'RECORD_OWNER' ? people.owner : undefined;

/**
 * The notifications of one occurrence, events given in the order they happened (e.g. APPROVAL_APPROVED, then
 * RECORD_STATE_CHANGED). An event is sent only when notifications.json lists it with IN_APP (no file: nothing). Nobody gets
 * a notice of what they did themselves, and one person gets one notice per occurrence: the first event that reaches them.
 */
export function notificationsFor(bundle: MetadataBundle, events: readonly NotificationEvent[], people: NotificationPeople): NotificationToSend[] {
  const configured = bundle.notifications?.events ?? [];
  const done = new Set<string>([userKey(people.actor)]);
  const out: NotificationToSend[] = [];
  for (const eventKey of events) {
    const conf = configured.find(e => e.eventKey === eventKey);
    if (!conf || !conf.channels.includes(NOTIFICATION_CHANNEL) || conf.recipientSelector !== NOTIFICATION_EVENTS[eventKey]) continue;
    const person = personOf(conf.recipientSelector, people);
    if (!person || !person.trim()) continue;
    const recipient = userKey(person);
    if (done.has(recipient)) continue;
    done.add(recipient);
    out.push({ eventKey, recipient, templateKey: conf.templateKey });
  }
  return out;
}

/** The places a notification text may hold. Record field values are never put in: the reader may not see that field. */
export const NOTIFICATION_PARAMS = ['actor', 'object', 'action', 'state'] as const;
export type NotificationParams = Partial<Record<typeof NOTIFICATION_PARAMS[number], string>>;

/** The text with its places filled, at read time in the reader's locale. A place without a value becomes empty. */
export function fillNotificationText(template: string, params: NotificationParams): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => ((NOTIFICATION_PARAMS as readonly string[]).includes(name) ? params[name as keyof NotificationParams] ?? '' : whole));
}
