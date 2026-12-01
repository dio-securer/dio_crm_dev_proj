// Shapes of approvals and notifications as the engine API answers them (F5-3/F5-4). The screens get them through the
// host's EngineClient (record panel) and InboxClient (approval box, notifications); they know no URL.
import type { FieldValue } from './types';

export type DecisionKind = 'approve' | 'reject' | 'cancel';
export interface ApprovalStepView { stepNo: number; stepKey: string; approver: string; approverName?: string; status: string; decidedAt?: string | null; comment?: string | null }
export interface ApprovalRequestView {
  id: string; objectKey: string; recordId: string; actionKey: string; fromState: string | null; toState: string | null;
  inputs: Record<string, FieldValue>; status: string; requester: string; requesterName?: string; requestedAt: string; currentStep: number;
  closedAt: string | null; closedBy: string | null; steps: ApprovalStepView[];
}
export interface PendingApproval {
  requestId: string; actionKey: string; requester: string; requesterName?: string; approver: string; approverName?: string;
  requestedAt: string; isApprover: boolean; isRequester: boolean;
}
/** F4-4 / F5-3: what may run now, which of it goes to approval, and the open request (then nothing may run). */
/** `ruleOff` (F7): actions an admin rule turns off on this record, with the rules. */
export interface AvailableActions { id: string; actions: string[]; approvalActions?: string[]; pending?: PendingApproval | null; ruleOff?: { action: string; rules: string[] }[] }
export interface NotificationItem {
  id: string; eventKey: string; objectKey: string; recordId: string; requestId: string | null;
  actor: string; actorName?: string; createdAt: string; readAt: string | null; text: string;
}
export type ApprovalBox = 'todo' | 'mine';
export interface Paged<T> { items: T[]; limit: number; offset: number }

/** The screen texts (`engine.*` terms) and every object's name and action names, in one locale. */
export interface InboxTexts { locale: string; texts: Record<string, string>; objects: Record<string, { label: string; actions: Record<string, string> }> }

/** How the approval box and notification screens reach the engine API. */
export interface InboxClient {
  texts(locale: string): Promise<InboxTexts>;
  box(box: ApprovalBox, offset: number): Promise<Paged<ApprovalRequestView>>;
  notifications(locale: string, query: { unread?: boolean; offset?: number }): Promise<Paged<NotificationItem>>;
  unreadCount(): Promise<{ count: number; more: boolean }>;
  markRead(id: string): Promise<unknown>;
  markAllRead(): Promise<unknown>;
}
/** Where an inbox item leads: the record's detail screen. */
export type OpenRecord = (objectKey: string, recordId: string) => void;
