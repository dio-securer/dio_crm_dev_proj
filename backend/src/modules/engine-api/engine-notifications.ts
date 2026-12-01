// Reading in-app notifications (F5-4, docs/framework/design/F5-approval.md): my list, my unread count, read marks, and the
// texts of the approval box and notification screens. A notification shows only while its reader can read the record now
// (object grant, row access, company, the same table); losing access hides it, record name included. The text is made
// here, in the reader's locale, from the published terms: {object} and {action} labels, {actor} the name of who acted, and
// {state} only when the reader may read the status field. Record field values are never put in.
import { fillNotificationText, isUiLocale, matchesPredicate } from '@dio-crm/engine';
import type { NotificationParams, RuntimeModel } from '@dio-crm/engine';
import type { StoredEngineNotification } from '../../database/crm-engine-notifications';
import { tableOf } from '../../database/crm-obj-names';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError, pageOf } from './engine-records';
import { namesFor } from './engine-people';

export const NOTIFICATION_PAGE_MAX = 50;
/** The unread count stops here; the screen shows "99+" when `more` is true. */
export const UNREAD_COUNT_MAX = 99;
const SCAN_PAGE = 50, SCAN_PAGES = 20;
const ID = /^[1-9][0-9]{0,17}$/;
const TEXT_PREFIX = 'engine.';

export interface NotificationView {
  id: string; eventKey: string; objectKey: string; recordId: string; requestId: string | null;
  actor: string; actorName: string; createdAt: string; readAt: string | null; text: string;
}

type Opened = Awaited<ReturnType<EngineRecords['open']>>;

/** Decides, per reader, which notifications they may see now; opens each object once and reads each record once. */
function visibility(records: EngineRecords, caller: Caller) {
  const objects = new Map<string, Promise<Opened | undefined>>();
  const rows = new Map<string, Promise<boolean>>();
  const opened = (key: string) => {
    if (!objects.has(key)) objects.set(key, records.open(caller, key).catch(() => undefined));
    return objects.get(key)!;
  };
  return {
    opened,
    async sees(n: StoredEngineNotification): Promise<Opened | undefined> {
      const o = await opened(n.objectKey);
      if (!o || tableOf(o.shape) !== n.recordTable) return undefined;
      const at = `${n.objectKey}\u0000${n.recordId}`;
      if (!rows.has(at)) rows.set(at, records.store.get(o.shape, o.scope, o.predicate, n.recordId).then(r => !!r && matchesPredicate(o.predicate, r.values), () => false));
      return (await rows.get(at)!) ? o : undefined;
    },
  };
}

/** The text of one notification in `locale`, under the published model; places without a value stay empty. */
export function notificationText(model: RuntimeModel, o: Opened, n: StoredEngineNotification, locale: string, actorName = n.actor): string {
  const ob = model.object(n.objectKey);
  const conf = model.bundle.notifications?.events.find(e => e.eventKey === n.eventKey);
  const term = (key: string | undefined) => (key ? model.term(key, locale) ?? key : '');
  const params: NotificationParams = { actor: actorName, object: term(ob?.object.labelKey) };
  const action = n.params.action;
  if (action) params.action = term(ob?.actions?.actions.find(a => a.key === action)?.labelKey) || action;
  const status = model.field(n.objectKey, 'status');
  if (n.params.state && status?.type === 'enum' && status.enumCodeGroup && (!o.access || o.access(status.key).read)) {
    params.state = term(model.codeValues(status.enumCodeGroup).find(c => c.code === n.params.state)?.labelKey) || n.params.state;
  }
  return fillNotificationText(term(conf?.templateKey ?? `engine.notification.${n.eventKey.toLowerCase()}`), params);
}

const localeOf = (query: Record<string, unknown>): string => {
  if (!isUiLocale(query.locale)) throw new EngineApiError(400, 'BAD_LOCALE');
  return query.locale;
};
const unreadOf = (v: unknown): boolean => {
  if (v === undefined || v === 'false') return false;
  if (v === 'true') return true;
  throw new EngineApiError(400, 'BAD_UNREAD');
};

/** My notifications, newest first, only those whose record I can read now. A page may hold fewer than `limit` items. */
export async function myNotifications(records: EngineRecords, caller: Caller, query: Record<string, unknown>): Promise<{ items: NotificationView[]; limit: number; offset: number }> {
  const locale = localeOf(query);
  const unread = unreadOf(query.unread);
  const page = pageOf(query);
  if (page.limit > NOTIFICATION_PAGE_MAX) throw new EngineApiError(400, 'BAD_PAGE');
  if (!records.store.transact) return { items: [], ...page };
  const scope = { companyId: caller.companyId, actor: caller.actor.userId };
  const list = await records.store.transact(records.now(), tx => tx.notifications.list(scope, { recipient: caller.actor.userId, unread, ...page }));
  const v = visibility(records, caller);
  const seen: [StoredEngineNotification, Opened][] = [];
  for (const n of list) { const o = await v.sees(n); if (o) seen.push([n, o]); }
  const name = await namesFor(records, caller.companyId, seen.map(([n]) => n.actor));
  const items: NotificationView[] = [];
  for (const [n, o] of seen) {
    items.push({ id: n.id, eventKey: n.eventKey, objectKey: n.objectKey, recordId: String(n.recordId), requestId: n.requestId === null ? null : String(n.requestId),
      actor: n.actor, actorName: name(n.actor), createdAt: n.createdAt, readAt: n.readAt, text: notificationText(o.current.model, o, n, locale, name(n.actor)) });
  }
  return { items, ...page };
}

/** How many of my unread notifications I can see now, up to 99; `more` when there are more than that. */
export async function unreadCount(records: EngineRecords, caller: Caller): Promise<{ count: number; more: boolean }> {
  if (!records.store.transact) return { count: 0, more: false };
  const scope = { companyId: caller.companyId, actor: caller.actor.userId };
  const v = visibility(records, caller);
  let count = 0;
  for (let p = 0; p < SCAN_PAGES; p++) {
    const list = await records.store.transact(records.now(), tx => tx.notifications.list(scope, { recipient: caller.actor.userId, unread: true, limit: SCAN_PAGE, offset: p * SCAN_PAGE }));
    for (const n of list) {
      if (!(await v.sees(n))) continue;
      if (++count > UNREAD_COUNT_MAX) return { count: UNREAD_COUNT_MAX, more: true };
    }
    if (list.length < SCAN_PAGE) break;
  }
  return { count, more: false };
}

/** Marks one of my notifications read; anyone else's (or an unknown id) is 404. */
export async function markNotificationRead(records: EngineRecords, caller: Caller, rawId: string): Promise<{ id: string; read: true }> {
  if (!ID.test(rawId) || !records.store.transact) throw new EngineApiError(404, 'NOTIFICATION_NOT_FOUND');
  const scope = { companyId: caller.companyId, actor: caller.actor.userId };
  const found = await records.store.transact(records.now(), tx => tx.notifications.markRead(scope, caller.actor.userId, Number(rawId)));
  if (!found) throw new EngineApiError(404, 'NOTIFICATION_NOT_FOUND');
  return { id: rawId, read: true };
}

export async function markAllNotificationsRead(records: EngineRecords, caller: Caller): Promise<{ read: true }> {
  if (records.store.transact) {
    const scope = { companyId: caller.companyId, actor: caller.actor.userId };
    await records.store.transact(records.now(), tx => tx.notifications.markAllRead(scope, caller.actor.userId));
  }
  return { read: true };
}

export interface InboxLabels { label: string; actions: Record<string, string> }
/**
 * The texts of the approval box and notification screens in one locale: `engine.*` terms (approval, notification and the
 * shared buttons and errors), and every object's name and action names, for the box columns. No record data.
 */
export async function inboxTexts(records: EngineRecords, query: Record<string, unknown>): Promise<{ locale: string; texts: Record<string, string>; objects: Record<string, InboxLabels> }> {
  const locale = localeOf(query);
  const model = await records.model();
  const texts: Record<string, string> = {};
  for (const t of model.bundle.terms?.translations ?? []) if (t.locale === locale && t.termKey.startsWith(TEXT_PREFIX)) texts[t.termKey] = t.text;
  const term = (key: string) => model.term(key, locale) ?? key;
  const objects: Record<string, InboxLabels> = {};
  for (const key of model.objectKeys()) {
    const ob = model.object(key)!;
    objects[key] = { label: term(ob.object.labelKey), actions: Object.fromEntries((ob.actions?.actions ?? []).map(a => [a.key, term(a.labelKey)])) };
  }
  return { locale, texts, objects };
}
