// My notifications (F5-5, route /engine/notifications): newest first, unread in bold. Opening one marks it read and goes
// to its record; "mark all as read" clears the rest. The text was made by the server in my language, for what I may read.
import { useEffect, useState } from 'react';
import type { InboxClient, InboxTexts, NotificationItem, OpenRecord, Paged } from './approval-types';
import { APPROVAL_TEXT as A, say, timeText } from './approval-text';
import type { DisplayOptions } from './text';
import { TEXT, errorText } from './text';
import { useLoad } from './use-load';

export interface NotificationRowsProps { texts: InboxTexts; page: Paged<NotificationItem>; onOpen: (n: NotificationItem) => void; display?: DisplayOptions }

/** One page of notifications (no loading of its own). */
export function NotificationRows({ texts, page, onOpen, display }: NotificationRowsProps) {
  if (!page.items.length) return <p className="engine-empty">{say(texts, A.notificationsEmpty)}</p>;
  return (
    <ul className="engine-notifications" data-engine="notifications">
      {page.items.map(n => (
        <li key={n.id} data-notification-id={n.id} data-event={n.eventKey} data-unread={n.readAt ? undefined : 'true'} className={n.readAt ? 'engine-notification' : 'engine-notification engine-unread'}>
          <button type="button" className="engine-link" onClick={() => onOpen(n)}>{n.readAt ? n.text : <strong>{n.text}</strong>}</button>
          <span className="engine-kicker">{timeText(texts.locale, n.createdAt, display)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface NotificationListProps { client: InboxClient; locale: string; open: OpenRecord; display?: DisplayOptions; onChange?: () => void }

export function NotificationList({ client, locale, open, display, onChange }: NotificationListProps) {
  const [unread, setUnread] = useState(false);
  const [offset, setOffset] = useState(0);
  const [turn, setTurn] = useState(0);
  const texts = useLoad(`inbox/${locale}`, () => client.texts(locale));
  const page = useLoad(`notifications/${locale}/${unread}/${offset}/${turn}`, () => client.notifications(locale, { unread, offset }));
  if (texts.state !== 'ready') return <p className="engine-status" role={texts.state === 'failed' ? 'alert' : 'status'}>{texts.state === 'failed' ? texts.failure.code : ''}</p>;
  const tx = texts.data, t = (key: string) => say(tx, key);
  const changed = () => { setTurn(x => x + 1); onChange?.(); };
  const openOne = async (n: NotificationItem) => {
    if (!n.readAt) await client.markRead(n.id).catch(() => undefined);
    onChange?.();
    open(n.objectKey, n.recordId);
  };
  return (
    <div className="engine-ui" lang={locale}>
      <section className="engine-page" data-engine="notification-list">
        <header className="engine-header">
          <h1>{t(A.notifications)}</h1>
          <div className="engine-actions">
            <button type="button" className="engine-button" data-filter="unread" aria-pressed={unread} onClick={() => { setUnread(!unread); setOffset(0); }}>{t(unread ? A.all : A.unread)}</button>
            <button type="button" className="engine-button" data-read-all onClick={async () => { await client.markAllRead().catch(() => undefined); changed(); }}>{t(A.readAll)}</button>
          </div>
        </header>
        {page.state === 'loading' && <p className="engine-status" role="status" aria-busy="true">{t(TEXT.loading)}</p>}
        {page.state === 'failed' && <div className="engine-banner" role="alert"><p>{errorText(tx, page.failure.code)}</p><button type="button" className="engine-button" onClick={page.reload}>{t(TEXT.retry)}</button></div>}
        {page.state === 'ready' && (
          <>
            <NotificationRows texts={tx} page={page.data} onOpen={n => void openOne(n)} display={display} />
            <div className="engine-pager">
              <button type="button" className="engine-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - page.data.limit))}>{t(TEXT.prev)}</button>
              <button type="button" className="engine-button" disabled={page.data.items.length < page.data.limit} onClick={() => setOffset(offset + page.data.limit)}>{t(TEXT.next)}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

/** The unread count as the app header shows it: nothing at 0, "99+" past 99. */
export function unreadLabel(count: { count: number; more: boolean } | undefined): string {
  if (!count || count.count <= 0) return '';
  return count.more ? `${count.count}+` : String(count.count);
}

export interface UnreadBadgeProps { client: Pick<InboxClient, 'unreadCount'>; label: string; onOpen: () => void; stamp?: string; everyMs?: number }

/** The header badge: the unread count, read again when `stamp` changes (e.g. the route) and every `everyMs`. */
export function UnreadBadge({ client, label, onOpen, stamp = '', everyMs = 60_000 }: UnreadBadgeProps) {
  const [tick, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick(x => x + 1), everyMs); return () => clearInterval(id); }, [everyMs]);
  const count = useLoad(`unread/${stamp}/${tick}`, () => client.unreadCount());
  const text = unreadLabel(count.state === 'ready' ? count.data : undefined);
  return (
    <button type="button" className="engine-unread-badge" data-engine="unread" aria-label={text ? `${label} ${text}` : label} onClick={onOpen}>
      <span aria-hidden="true">{label}</span>{text && <span className="engine-count" data-unread-count>{text}</span>}
    </button>
  );
}
