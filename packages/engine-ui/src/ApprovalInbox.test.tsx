import { describe, expect, it } from 'vitest';
import { ApprovalBoxTable } from './ApprovalInbox';
import type { ApprovalRequestView, InboxTexts, NotificationItem } from './approval-types';
import { NotificationRows, unreadLabel } from './NotificationList';
import { uiModel } from './testing/fixtures';
import { hostElements, html } from './testing/render';

const model = uiModel('lead');
const texts: InboxTexts = { locale: 'en-US', texts: model.texts, objects: { lead: { label: 'Lead', actions: { exclude: 'Exclude' } } } };
const row = (id: string, status: string): ApprovalRequestView => ({ id, objectKey: 'lead', recordId: '9', actionKey: 'exclude', fromState: null, toState: null, inputs: {},
  status, requester: 'U-REP', requesterName: 'Rep Kim', requestedAt: '2026-12-01T01:00:00.000Z', currentStep: 1, closedAt: null, closedBy: null, steps: [] });
const notice = (id: string, readAt: string | null): NotificationItem => ({ id, eventKey: 'APPROVAL_REQUESTED', objectKey: 'lead', recordId: '9', requestId: '5',
  actor: 'U-REP', actorName: 'Rep Kim', createdAt: '2026-12-01T01:00:00.000Z', readAt, text: `notice ${id}` });

describe('approval box (F5-5)', () => {
  it('shows object, record, action, requester, time and status, with names from the inbox texts', () => {
    const out = html(<ApprovalBoxTable texts={texts} page={{ items: [row('5', 'PENDING')], limit: 20, offset: 0 }} open={() => undefined} />);
    for (const text of ['Lead', '#9', 'Exclude', 'Rep Kim', 'Pending']) expect(out).toContain(text);
    expect(out).toContain('data-open="lead/9"');
    expect(out).not.toContain('engine.approval.');
  });

  it('the record link opens its detail screen; an empty box says so', () => {
    const opened: string[] = [];
    const table = <ApprovalBoxTable texts={texts} page={{ items: [row('5', 'APPROVED')], limit: 20, offset: 0 }} open={(o, id) => opened.push(`${o}/${id}`)} />;
    const link = hostElements(table).find(e => e.props['data-open'] === 'lead/9')!;
    (link.props.onClick as () => void)();
    expect(opened).toEqual(['lead/9']);
    expect(html(<ApprovalBoxTable texts={texts} page={{ items: [], limit: 20, offset: 0 }} open={() => undefined} />)).toContain('No approvals.');
  });
});

describe('notification list (F5-5)', () => {
  it('unread notices are bold and marked; read ones are plain', () => {
    const out = html(<NotificationRows texts={texts} page={{ items: [notice('2', null), notice('1', '2026-12-01T02:00:00.000Z')], limit: 20, offset: 0 }} onOpen={() => undefined} />);
    expect(out).toMatch(/data-notification-id="2"[^>]*data-unread="true"/);
    expect(out).toContain('<strong>notice 2</strong>');
    expect(out).not.toMatch(/data-notification-id="1"[^>]*data-unread/);
    expect(out).not.toContain('<strong>notice 1</strong>');
  });

  it('opening a notice hands it to the host; an empty list says so', () => {
    const seen: string[] = [];
    const rows = <NotificationRows texts={texts} page={{ items: [notice('2', null)], limit: 20, offset: 0 }} onOpen={n => seen.push(n.id)} />;
    (hostElements(rows).find(e => e.type === 'button')!.props.onClick as () => void)();
    expect(seen).toEqual(['2']);
    expect(html(<NotificationRows texts={texts} page={{ items: [], limit: 20, offset: 0 }} onOpen={() => undefined} />)).toContain('No notifications.');
  });

  it('the header count: nothing at zero, the number, 99+ past 99', () => {
    expect(unreadLabel(undefined)).toBe('');
    expect(unreadLabel({ count: 0, more: false })).toBe('');
    expect(unreadLabel({ count: 7, more: false })).toBe('7');
    expect(unreadLabel({ count: 99, more: true })).toBe('99+');
  });
});
