// The route entry of the generic engine screens (F2-5). It only connects: the URL to a route, the shared API client to
// the engine API, the app's language to the model. Every screen is drawn by @dio-crm/engine-ui from published metadata.
// F5-5: the approval box, the notification list and the header's unread badge are connected here too.
import { useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApprovalInbox, BOX_PAGE, EngineObjectPage, NotificationList, UnreadBadge } from '@dio-crm/engine-ui';
import type { EngineClient, InboxClient } from '@dio-crm/engine-ui';
import '@dio-crm/engine-ui/engine-ui.css';
import { apiDelete, apiDownload, apiGet, apiPatch, apiPost, apiPut, apiUpload, saveBlob } from '../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../i18n/locale-resolver';
import { ENGINE_NOTIFICATIONS_PATH, engineApi, enginePath, parseEngineRoute } from './engine-route';
import { useHqMock } from '../hq-mock/HqMockProvider';
import { isGlobalExecutiveDemoMode } from '../demo/demo-mode';

const client: EngineClient = {
  model: (object, locale) => apiGet(engineApi.model(object, locale)),
  list: (object, query) => apiGet(engineApi.records(object, query)),
  counts: (object, field, query) => apiGet(engineApi.counts(object, field, query)),
  get: (object, id) => apiGet(engineApi.record(object, id)),
  history: (object, id) => apiGet(engineApi.history(object, id)),
  action: (object, id, action, inputs) => apiPost(engineApi.action(object, id, action), inputs),
  available: (object, id) => apiGet(engineApi.available(object, id)),
  approvals: (object, id) => apiGet(engineApi.approvals(object, id)),
  decide: (requestId, kind, body) => apiPost(engineApi.decide(requestId, kind), body),
  users: text => apiGet(engineApi.users(text)),
  lookup: (object, query) => apiGet(engineApi.lookup(object, query)),
  changeOwner: (object, ids, owner) => apiPost(engineApi.owner(object), { ids, owner }),
  create: (object, values) => apiPost(engineApi.records(object), values),
  update: (object, id, values) => apiPatch(engineApi.record(object, id), values),
  remove: (object, id) => apiDelete(engineApi.record(object, id)),
  files: (object, id) => apiGet(engineApi.files(object, id)),
  uploadFile: (object, id, file, kind) => apiUpload(`${engineApi.files(object, id)}${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`, file),
  // F15-4: phones hand the file to the share sheet; the share is recorded only once the sheet took it.
  shareFile: async (object, id, file) => {
    const out = await apiDownload(engineApi.files(object, id, file.id));
    const sent = new File([out.blob], out.filename ?? file.name, { type: file.contentType });
    if (!navigator.canShare?.({ files: [sent] })) { saveBlob(out.blob, sent.name); return; }
    await navigator.share({ files: [sent], title: sent.name });
    await apiPost(`${engineApi.files(object, id, file.id)}/share`);
  },
  downloadFile: async (object, id, file) => {
    const out = await apiDownload(engineApi.files(object, id, file.id));
    saveBlob(out.blob, out.filename ?? file.name);
  },
  removeFile: (object, id, fileId) => apiDelete(engineApi.files(object, id, fileId)),
  fileEvents: (object, id) => apiGet(`${engineApi.files(object, id)}/events`),
  comments: (object, id) => apiGet(`${engineApi.record(object, id)}/comments`),
  addComment: (object, id, body) => apiPost(`${engineApi.record(object, id)}/comments`, { body }),
  removeComment: (object, id, commentId) => apiDelete(`${engineApi.record(object, id)}/comments/${encodeURIComponent(commentId)}`),
  erpReturns: (object, id) => apiGet(`${engineApi.record(object, id)}/erp-returns`),
  erpReturnLines: (object, id, movNo) => apiGet(`${engineApi.record(object, id)}/erp-returns/${encodeURIComponent(movNo)}`),
  linkErpReturn: (object, id, movNo) => apiPost(`${engineApi.record(object, id)}/erp-returns/${encodeURIComponent(movNo)}/link`),
  saveLines: (object, id, child, body) => apiPut(`${engineApi.record(object, id)}/lines/${encodeURIComponent(child)}`, body),
  accountVisits: id => apiGet(engineApi.accountVisits(id)),
};

const inbox: InboxClient = {
  texts: locale => apiGet(engineApi.inboxTexts(locale)),
  box: (box, offset) => apiGet(engineApi.box(box, { limit: BOX_PAGE, offset })),
  notifications: (locale, query) => apiGet(engineApi.notifications(locale, { ...query, limit: BOX_PAGE })),
  unreadCount: () => apiGet(engineApi.unreadCount()),
  markRead: id => apiPost(engineApi.markRead(id)),
  markAllRead: () => apiPost(engineApi.markAllRead()),
};
const useLocale = () => normalizeLocale(useTranslation().i18n.language) ?? DEFAULT_LOCALE;

export function ApprovalInboxScreen() {
  const go = useNavigate(), locale = useLocale();
  return <main><ApprovalInbox client={inbox} locale={locale} open={(object, id) => go(enginePath(object, { mode: 'detail', id }))} /></main>;
}

export function NotificationListScreen() {
  const go = useNavigate(), locale = useLocale();
  return <main><NotificationList client={inbox} locale={locale} open={(object, id) => go(enginePath(object, { mode: 'detail', id }))} /></main>;
}

/** The header badge: my unread notifications, read again on every route change; it opens the notification list. */
export function EngineUnreadBadge({ label }: { label: string }) {
  const go = useNavigate(), where = useLocation(), hq = useHqMock();
  // Not in the HQ mock or the executive demo: those run without an engine sign-in and must send no other token.
  if (hq.enabled || isGlobalExecutiveDemoMode()) return null;
  return <UnreadBadge client={inbox} label={label} stamp={where.pathname} onOpen={() => go(ENGINE_NOTIFICATIONS_PATH)} />;
}

export function EngineScreen() {
  const params = useParams(), [search] = useSearchParams(), go = useNavigate(), { i18n } = useTranslation();
  const object = params.object ?? '', route = parseEngineRoute(params['*'] ?? '', search);
  if (!/^[a-z][a-z0-9_]{0,99}$/.test(object) || !route) return <main role="alert">ENGINE_SCREEN_NOT_FOUND</main>;
  return (
    <main>
      <EngineObjectPage client={client} objectKey={object} locale={normalizeLocale(i18n.language) ?? DEFAULT_LOCALE} route={route}
        navigate={(next, other) => go(enginePath(other ?? object, next))} />
    </main>
  );
}
