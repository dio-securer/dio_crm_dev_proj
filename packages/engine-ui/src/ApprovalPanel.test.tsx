import { describe, expect, it } from 'vitest';
import { ActionPanel } from './ActionPanel';
import { ApprovalPanel, decisionBody, decisionsFor } from './ApprovalPanel';
import type { ApprovalRequestView, PendingApproval } from './approval-types';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const lead = { ...uiModel('lead'), actions: [{ key: 'exclude', label: 'Exclude', confirm: 'Exclude it?', permission: 'lead.status.change', inputs: [] }] };
const request = (status: string, more: Partial<ApprovalRequestView> = {}): ApprovalRequestView => ({
  id: '5', objectKey: 'lead', recordId: '1', actionKey: 'exclude', fromState: 'NEW', toState: 'CONTACT_EXCLUDED', inputs: { reason: 'duplicate hospital' },
  status, requester: 'U-REP', requesterName: 'Rep Kim', requestedAt: '2026-12-01T01:00:00.000Z', currentStep: 1, closedAt: null, closedBy: null,
  steps: [{ stepNo: 1, stepKey: 'head', approver: 'U-HEAD', approverName: 'Head Lee', status: status === 'PENDING' ? 'PENDING' : status }], ...more });
const pending = (me: Partial<PendingApproval>): PendingApproval => ({ requestId: '5', actionKey: 'exclude', requester: 'U-REP', requesterName: 'Rep Kim', approver: 'U-HEAD',
  approverName: 'Head Lee', requestedAt: '2026-12-01T01:00:00.000Z', isApprover: false, isRequester: false, ...me });
const panel = (p: PendingApproval | null, items: ApprovalRequestView[], initialOpen?: 'approve' | 'reject' | 'cancel') =>
  html(<ApprovalPanel model={lead} pending={p} items={items} decide={async () => undefined} onDone={() => undefined} initialOpen={initialOpen} />);

describe('approval panel (F5-5)', () => {
  it('the approver sees approve and reject, the requester withdraw, anyone else no button', () => {
    expect(decisionsFor(pending({ isApprover: true }))).toEqual(['approve', 'reject']);
    expect(decisionsFor(pending({ isRequester: true }))).toEqual(['cancel']);
    expect(decisionsFor(pending({}))).toEqual([]);
    expect(decisionsFor(null)).toEqual([]);
    const approver = panel(pending({ isApprover: true }), [request('PENDING')]);
    expect(approver).toContain('data-decision="approve"');
    expect(approver).toContain('data-decision="reject"');
    expect(approver).not.toContain('data-decision="cancel"');
    const requester = panel(pending({ isRequester: true }), [request('PENDING')]);
    expect(requester).toContain('data-decision="cancel"');
    expect(requester).not.toContain('data-decision="approve"');
    const other = panel(pending({}), [request('PENDING')]);
    expect(other).toContain('data-approval="pending"');
    expect(other).not.toContain('data-decision=');
  });

  it('shows who approves, who asked, and the reason, with names and terms in the user\'s language', () => {
    const out = panel(pending({}), [request('PENDING')]);
    expect(out).toContain('Head Lee');
    expect(out).toContain('Rep Kim');
    expect(out).toContain('duplicate hospital');
    expect(out).toContain('Waiting for approval');
    expect(out).not.toContain('engine.approval.');
    const ko = html(<ApprovalPanel model={{ ...uiModel('lead', 'ko-KR'), actions: lead.actions }} pending={pending({})} items={[request('PENDING')]} decide={async () => undefined} onDone={() => undefined} />);
    expect(ko).not.toContain('Waiting for approval');
    expect(ko).not.toContain('engine.approval.');
  });

  it('a rejection needs a reason; an approval comment is optional; the body names the field', () => {
    expect(panel(pending({ isApprover: true }), [request('PENDING')], 'reject')).toMatch(/<textarea name="text" maxLength="500" required=""/);
    expect(panel(pending({ isApprover: true }), [request('PENDING')], 'approve')).not.toContain('required=""');
    // A form the viewer may not use is not opened.
    expect(panel(pending({ isRequester: true }), [request('PENDING')], 'approve')).not.toContain('data-decision-form');
    expect(decisionBody('approve', ' ok ')).toEqual({ comment: 'ok' });
    expect(decisionBody('reject', 'no')).toEqual({ reason: 'no' });
    expect(decisionBody('cancel', '  ')).toEqual({});
  });

  it('lists past requests with their result; shows nothing without requests', () => {
    const out = panel(null, [request('REJECTED', { id: '4', closedAt: '2026-12-01T02:00:00.000Z', steps: [{ stepNo: 1, stepKey: 'head', approver: 'U-HEAD', approverName: 'Head Lee', status: 'REJECTED', decidedAt: '2026-12-01T02:00:00.000Z', comment: 'still active' }] })]);
    expect(out).toContain('data-approval="history"');
    expect(out).toContain('data-status="REJECTED"');
    expect(out).toContain('Rejected');
    expect(out).toContain('still active');
    expect(out).not.toContain('data-approval="pending"');
    expect(panel(null, [])).toBe('');
  });

  it('an action that goes to approval is marked and its form says a request will be sent', () => {
    const marked = html(<ActionPanel model={lead} approvalActions={['exclude']} run={async () => undefined} onDone={() => undefined} initialOpen="exclude" />);
    expect(marked).toContain('data-approval="required"');
    expect(marked).toContain('Needs approval');
    expect(marked).toContain('sent for approval');
    expect(marked).not.toContain('Exclude it?');
    const plain = html(<ActionPanel model={lead} run={async () => undefined} onDone={() => undefined} initialOpen="exclude" />);
    expect(plain).not.toContain('data-approval');
    expect(plain).toContain('Exclude it?');
  });
});
