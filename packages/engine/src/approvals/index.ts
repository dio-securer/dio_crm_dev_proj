// Approval and in-app notifications (F5-2): the pure parts. Storage is in the backend's database folder (G07).
export { objectApproval, policiesFor, actionHasApproval, pickPolicy, routeSteps } from './policy';
export type { PolicyPick } from './policy';
export { resolveApprovers, userKey, sameUser } from './approvers';
export type { ApproverRefusal, ApproverResult, ResolvedStep } from './approvers';
export { REQUEST_STATUSES, STEP_STATUSES, DECISION_TEXT_MAX, newRequestState, currentStep, applyDecision } from './state';
export type { RequestStatus, StepStatus, ApprovalStep, ApprovalState, DecisionKind, Decision, DecisionError, DecisionOutcome, DecisionResult } from './state';
export { recordOwnerField, notificationsFor, NOTIFICATION_PARAMS, fillNotificationText } from './notifications';
export type { NotificationPeople, NotificationToSend, NotificationParams } from './notifications';
