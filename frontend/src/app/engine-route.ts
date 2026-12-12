// URLs of the generic engine screens (F2-5): /engine/<object>, /engine/<object>/new, /engine/<object>/<id>,
// /engine/<object>/<id>/edit. A list keeps its view and offset in the query string.
import type { EngineRoute } from '@dio-crm/engine-ui';

export const ENGINE_BASE = '/engine';
const ID = /^[1-9][0-9]{0,14}$/;
const VIEW = /^[\w.-]{1,100}$/;

/** The route named by the part of the path after the object, or undefined when it is not one of the four screens. */
export function parseEngineRoute(rest: string, search: URLSearchParams): EngineRoute | undefined {
  const parts = rest.split('/').filter(Boolean);
  if (parts.length === 0) {
    const view = search.get('view'), offset = Number(search.get('offset') ?? 0), text = (search.get('search') ?? '').trim();
    return { mode: 'list', ...(view && VIEW.test(view) ? { view } : {}), ...(Number.isSafeInteger(offset) && offset > 0 ? { offset } : {}),
      ...(text && text.length <= 100 ? { search: text } : {}) };
  }
  if (parts.length === 1 && parts[0] === 'new') return { mode: 'create' };
  if (parts.length === 1 && ID.test(parts[0])) return { mode: 'detail', id: parts[0] };
  if (parts.length === 2 && ID.test(parts[0]) && parts[1] === 'edit') return { mode: 'edit', id: parts[0] };
  return undefined;
}

export function enginePath(object: string, route: EngineRoute): string {
  const base = `${ENGINE_BASE}/${encodeURIComponent(object)}`;
  if (route.mode === 'create') return `${base}/new`;
  if (route.mode === 'detail') return `${base}/${encodeURIComponent(route.id)}`;
  if (route.mode === 'edit') return `${base}/${encodeURIComponent(route.id)}/edit`;
  const query = new URLSearchParams();
  if (route.view) query.set('view', route.view);
  if (route.offset) query.set('offset', String(route.offset));
  if (route.search) query.set('search', route.search);
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}

/** The engine API paths the screens call. Values go through encodeURIComponent / URLSearchParams, never string joins. */
export const engineApi = {
  users: (text: string) => `/api/engine/users?${new URLSearchParams({ q: text })}`,
  /** F11-2: the record picker's lookup by name, optionally under a parent reference. */
  lookup(object: string, query: { text: string; ref?: { field: string; value: string }; for?: string }) {
    const q = new URLSearchParams({ q: query.text });
    if (query.ref) q.set(`ref.${query.ref.field}`, query.ref.value);
    if (query.for) q.set('for', query.for);
    return `/api/engine/objects/${encodeURIComponent(object)}/lookup?${q}`;
  },
  owner: (object: string) => `/api/engine/objects/${encodeURIComponent(object)}/records/owner`,
  model: (object: string, locale: string) => `/api/engine/objects/${encodeURIComponent(object)}/ui?${new URLSearchParams({ locale })}`,
  record: (object: string, id: string) => `/api/engine/objects/${encodeURIComponent(object)}/records/${encodeURIComponent(id)}`,
  records(object: string, query: { view?: string; limit?: number; offset?: number; ref?: { field: string; value: string }; search?: string } = {}) {
    const q = new URLSearchParams();
    if (query.search) q.set('search', query.search);
    if (query.view) q.set('view', query.view);
    if (query.limit !== undefined) q.set('limit', String(query.limit));
    if (query.offset) q.set('offset', String(query.offset));
    if (query.ref) q.set(`ref.${query.ref.field}`, query.ref.value);
    const text = q.toString();
    return `/api/engine/objects/${encodeURIComponent(object)}/records${text ? `?${text}` : ''}`;
  },
  counts(object: string, field: string, query: { view?: string; search?: string } = {}) {
    const q = new URLSearchParams({ field });
    if (query.view) q.set('view', query.view);
    if (query.search) q.set('search', query.search);
    return `/api/engine/objects/${encodeURIComponent(object)}/counts?${q}`;
  },
  /** F4-4: the actions available on the record in its current state. */
  available(object: string, id: string) {
    return `${engineApi.record(object, id)}/actions`;
  },
  action(object: string, id: string, action: string) {
    return `${engineApi.record(object, id)}/actions/${encodeURIComponent(action)}`;
  },
  history(object: string, id: string) {
    return `${engineApi.record(object, id)}/history`;
  },
  /** F14: a record's files, one file, and the file events. */
  files(object: string, id: string, fileId?: string) {
    return `${engineApi.record(object, id)}/files${fileId ? `/${encodeURIComponent(fileId)}` : ''}`;
  },
  /** F5-3: a record's approval requests, my approval box, and the three decisions. */
  approvals(object: string, id: string) {
    return `${engineApi.record(object, id)}/approvals`;
  },
  box(box: 'todo' | 'mine', query: { limit?: number; offset?: number } = {}) {
    const q = new URLSearchParams({ box });
    if (query.limit !== undefined) q.set('limit', String(query.limit));
    if (query.offset) q.set('offset', String(query.offset));
    return `/api/engine/approvals?${q}`;
  },
  decide(requestId: string, kind: 'approve' | 'reject' | 'cancel') {
    return `/api/engine/approvals/${encodeURIComponent(requestId)}/${kind}`;
  },
  /** F5-4: my notifications, the unread count, read marks, and the texts of both inbox screens. */
  notifications(locale: string, query: { unread?: boolean; limit?: number; offset?: number } = {}) {
    const q = new URLSearchParams({ locale });
    if (query.unread) q.set('unread', 'true');
    if (query.limit !== undefined) q.set('limit', String(query.limit));
    if (query.offset) q.set('offset', String(query.offset));
    return `/api/engine/notifications?${q}`;
  },
  unreadCount: () => '/api/engine/notifications/count',
  markRead: (id: string) => `/api/engine/notifications/${encodeURIComponent(id)}/read`,
  markAllRead: () => '/api/engine/notifications/read-all',
  inboxTexts: (locale: string) => `/api/engine/inbox/ui?${new URLSearchParams({ locale })}`,
  /** F12-2: my menu in one locale. */
  menu: (locale: string) => `/api/engine/menu?${new URLSearchParams({ locale })}`,
  /** F17: the home screen's targets and results, the visit statistics, the idle accounts and an account's monthly visits. */
  targets: (query: Record<string, string>) => `/api/engine/targets/summary?${new URLSearchParams(query)}`,
  visitStats: (query: Record<string, string>) => `/api/engine/visits/stats?${new URLSearchParams(query)}`,
  idleAccounts: (query: Record<string, string>) => `/api/engine/visits/idle?${new URLSearchParams(query)}`,
  accountVisits: (id: string) => `/api/engine/visits/accounts/${encodeURIComponent(id)}/monthly`,
};

/** F5-5: the approval box and notification screens (a fixed path each, ahead of /engine/:object). */
export const ENGINE_APPROVALS_PATH = `${ENGINE_BASE}/approvals`;
export const ENGINE_NOTIFICATIONS_PATH = `${ENGINE_BASE}/notifications`;
/** F17-5: the home screen (the first screen when the menu has it), the visit statistics and the idle accounts. */
export const ENGINE_HOME_PATH = `${ENGINE_BASE}/home`;
export const ENGINE_VISITS_PATH = `${ENGINE_BASE}/visits`;
export const ENGINE_IDLE_PATH = `${ENGINE_BASE}/visits/idle`;
