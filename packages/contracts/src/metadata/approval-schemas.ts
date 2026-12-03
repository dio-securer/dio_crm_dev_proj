// Approval and in-app notification schemas (F5-1), split from schemas.ts (F11-3) to keep that file within the size limit
// (G03). schemas.ts re-exports everything here, so every import of these names stays as it was.
import { z } from 'zod';
import { payloadSchemas } from '../admin/schemas';

const P = payloadSchemas;
const key = z.string().min(1).max(100);
const lowerSnake = z.string().max(100).regex(/^[a-z][a-z0-9_]*$/);

/**
 * Approval (F5-1, docs/framework/design/F5-approval.md): the admin APPROVAL payload widened by `.extend` with three things only:
 * the object it belongs to (`entity`), the transition actions a policy is attached to (`actionKeys`), and the approver type
 * ORG_HEAD (the head of the requester's unit in the approved org chart). The admin APPROVAL payload itself is not changed.
 */
const adminPolicy = P.APPROVAL.shape.policies.element, adminRoute = P.APPROVAL.shape.routes.element;
const adminStep = adminRoute.shape.steps.element, adminApprover = adminStep.shape.approvers.element;
export const APPROVER_TYPES = [...adminApprover.shape.type.options, 'ORG_HEAD'] as const;
/** What F5 runs (anything else is B03): one approver of type ORG_HEAD per SEQUENTIAL step, no due days, no alternate. */
export const APPROVAL_SUPPORTED = { mode: 'SEQUENTIAL', approverType: 'ORG_HEAD', dueBusinessDays: 0 } as const;
/** `requester`: the head of the requester's unit. `next`: the head of the unit above the previous step's approver's unit. */
export const APPROVER_KEYS = ['requester', 'next'] as const;
export type ApproverKey = typeof APPROVER_KEYS[number];
export const approvalApproverSchema = adminApprover.extend({ type: z.enum(APPROVER_TYPES) }).strict();
export const approvalStepSchema = adminStep.extend({ approvers: z.array(approvalApproverSchema).min(1) }).strict();
export const approvalRouteSchema = adminRoute.extend({ steps: z.array(approvalStepSchema).min(1) }).strict();
export const approvalPolicySchema = adminPolicy.extend({ actionKeys: z.array(key).min(1).max(50) }).strict();
export const objectApprovalSchema = P.APPROVAL.extend({ entity: lowerSnake, policies: z.array(approvalPolicySchema), routes: z.array(approvalRouteSchema) }).strict();
export type ObjectApproval = z.infer<typeof objectApprovalSchema>;
export type ApprovalPolicy = z.infer<typeof approvalPolicySchema>;
export type ApprovalRoute = z.infer<typeof approvalRouteSchema>;

/**
 * In-app notifications (F5-1): metadata/notifications.json is the admin NOTIFICATION payload as it is. These are the events
 * the engine raises and the one recipient each may name (N01, N02). Texts are TERM keys (`templateKey`), so `templates` stays empty.
 */
export const NOTIFICATION_EVENTS = {
  APPROVAL_REQUESTED: 'APPROVER',
  APPROVAL_APPROVED: 'REQUESTER',
  APPROVAL_REJECTED: 'REQUESTER',
  APPROVAL_CANCELLED: 'APPROVER',
  RECORD_STATE_CHANGED: 'RECORD_OWNER',
} as const;
export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;
export type NotificationRecipient = typeof NOTIFICATION_EVENTS[NotificationEvent];
/** The only channel F5 sends on (EMAIL is N03). */
export const NOTIFICATION_CHANNEL = 'IN_APP';
