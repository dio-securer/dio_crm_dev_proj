// Texts of the approval and notification screens (F5-5): every text is an `engine.approval.*` / `engine.notification.*`
// term from the metadata, shown as its key when it has no translation (as text.ts does for the other screens).
import type { DisplayOptions } from './text';

export const APPROVAL_TEXT = {
  title: 'engine.approval.title', pending: 'engine.approval.pending', approver: 'engine.approval.approver', requester: 'engine.approval.requester',
  requestedAt: 'engine.approval.requestedAt', reason: 'engine.approval.reason', comment: 'engine.approval.comment', approve: 'engine.approval.approve',
  reject: 'engine.approval.reject', cancel: 'engine.approval.cancel', badge: 'engine.approval.badge', confirm: 'engine.approval.confirm',
  history: 'engine.approval.history', empty: 'engine.approval.empty', inbox: 'engine.approval.inbox', todo: 'engine.approval.box.todo',
  mine: 'engine.approval.box.mine', object: 'engine.approval.object', record: 'engine.approval.record', action: 'engine.approval.action',
  status: 'engine.approval.status', decidedAt: 'engine.approval.decidedAt', step: 'engine.approval.step', locked: 'engine.approval.locked',
  statusPrefix: 'engine.approval.status.',
  notifications: 'engine.notification.title', notificationsEmpty: 'engine.notification.empty', readAll: 'engine.notification.readAll',
  unread: 'engine.notification.unread', all: 'engine.notification.all', open: 'engine.notification.open', markRead: 'engine.notification.markRead',
} as const;

type Texts = { texts: Record<string, string> };
export const say = (t: Texts, key: string): string => t.texts[key] ?? key;
export const statusText = (t: Texts, status: string): string => say(t, `${APPROVAL_TEXT.statusPrefix}${status}`);
/** A person as the screens show them: the name, or the id when there is none. */
export const personText = (id: string, name?: string): string => (name && name !== id ? name : id);

/** A stored time in the reader's language (and the host's time zone, when given). */
export function timeText(locale: string, iso: string | null | undefined, display: DisplayOptions = {}): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', ...(display.timeZone ? { timeZone: display.timeZone } : {}) }).format(at);
}
