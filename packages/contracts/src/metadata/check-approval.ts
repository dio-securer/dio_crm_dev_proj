// Load-time checks of approval (objects/<object>/approval.json) and in-app notifications (notifications.json), F5-1.
// Design: docs/framework/design/F5-approval.md. Pure; no I/O. check-object.ts is near the G03 limit, so these live here.
import { Context, at, checkCondition, checkLabel, checkUnique } from './context';
import { DETAILS, KIND_LABELS } from './messages';
import { APPROVAL_SUPPORTED, APPROVER_KEYS, NOTIFICATION_CHANNEL, NOTIFICATION_EVENTS, ObjectApproval, ObjectBundle } from './schemas';

type Step = ObjectApproval['routes'][number]['steps'][number];

/** B03 for every value of one step that F5 does not run; the message names the field. */
function checkStep(ctx: Context, step: Step, p: string) {
  const unsupported = (field: string, value: unknown) => ctx.add('B03_APPROVAL_UNSUPPORTED', `${p}/${field}`, { field, value: String(value) });
  if (step.mode !== APPROVAL_SUPPORTED.mode) unsupported('mode', step.mode);
  if (step.approvers.length !== 1) unsupported('approvers', step.approvers.length);
  step.approvers.forEach((a, k) => {
    if (a.type !== APPROVAL_SUPPORTED.approverType) unsupported(`approvers[#${k}]/type`, a.type);
    if (!(APPROVER_KEYS as readonly string[]).includes(a.key)) unsupported(`approvers[#${k}]/key`, a.key);
  });
  if (step.dueBusinessDays !== APPROVAL_SUPPORTED.dueBusinessDays) unsupported('dueBusinessDays', step.dueBusinessDays);
  if (step.alternateMembershipId !== undefined) unsupported('alternateMembershipId', step.alternateMembershipId);
}

function checkRoutes(ctx: Context, ap: ObjectApproval, base: string) {
  checkUnique(ctx, ap.routes.map((r, i) => ({ name: r.key, path: `${base}/routes${at(r.key, i)}/key` })), KIND_LABELS.approvalRoute);
  ap.routes.forEach((r, i) => {
    const rp = `${base}/routes${at(r.key, i)}`;
    checkUnique(ctx, r.steps.map((s, j) => ({ name: s.id, path: `${rp}/steps${at(s.id, j)}/id` })), KIND_LABELS.approvalStep);
    checkUnique(ctx, r.steps.map((s, j) => ({ name: String(s.order), path: `${rp}/steps${at(s.id, j)}/order` })), KIND_LABELS.approvalStepOrder);
    r.steps.forEach((s, j) => checkStep(ctx, s, `${rp}/steps${at(s.id, j)}`));
    // The first step (smallest order) must resolve from the requester; `next` needs a step before it.
    // A later step must be `next`: `requester` there would name the first step's approver again and fail at run time.
    [...r.steps].sort((a, b) => a.order - b.order).forEach((step, n) => {
      const want = n === 0 ? 'requester' : 'next', j = r.steps.indexOf(step);
      if (step.approvers.some(a => a.key !== want)) ctx.add('B05_APPROVAL_FIRST_STEP', `${rp}/steps${at(step.id, j)}/approvers`, { route: r.key });
    });
  });
}

/** The actions of the object that sit on a transition of its workflow, when the workflow is on. */
function transitionActions(ob: ObjectBundle): Set<string> {
  const wf = ob.workflow;
  return new Set(wf && wf.enabled ? wf.transitions.map(t => t.actionKey) : []);
}

export function checkApproval(ctx: Context, ob: ObjectBundle, index: number): void {
  const ap = ob.approval;
  if (!ap) return;
  const entity = ob.object.key, base = `objects${at(entity, index)}/approval`;
  if (ap.entity !== entity) ctx.add('R01_UNKNOWN_ENTITY', `${base}/entity`, { entity: ap.entity });
  const actions = new Set((ob.actions?.actions ?? []).map(a => a.key)), onTransition = transitionActions(ob);
  const routes = new Set(ap.routes.map(r => r.key));
  checkUnique(ctx, ap.policies.map((p, i) => ({ name: p.id, path: `${base}/policies${at(p.id, i)}/id` })), KIND_LABELS.approvalPolicy);
  const byAction = new Map<string, { id: string; priority: number }[]>();
  ap.policies.forEach((p, i) => {
    const pp = `${base}/policies${at(p.id, i)}`;
    p.actionKeys.forEach((action, j) => {
      const ak = `${pp}/actionKeys[#${j}]`;
      if (!actions.has(action)) ctx.add('R07_UNKNOWN_ACTION', ak, { action, entity });
      else if (!onTransition.has(action)) ctx.add('B01_APPROVAL_NOT_TRANSITION', ak, { action });
      const list = byAction.get(action) ?? [];
      const tie = list.find(o => o.priority === p.priority && o.id !== p.id);
      if (tie) ctx.add('B04_APPROVAL_PRIORITY_TIE', `${pp}/priority`, { action, policy: p.id, other: tie.id });
      list.push({ id: p.id, priority: p.priority });
      byAction.set(action, list);
    });
    checkCondition(ctx, entity, p.condition, `${pp}/condition`);
    if (!routes.has(p.routeKey)) ctx.add('B02_APPROVAL_UNKNOWN_ROUTE', `${pp}/routeKey`, { policy: p.id, route: p.routeKey });
  });
  checkRoutes(ctx, ap, base);
}

/** notifications.json: known events only, the one recipient each event allows, IN_APP only, texts as TERM keys. */
export function checkNotifications(ctx: Context): void {
  const n = ctx.bundle.notifications;
  if (!n) return;
  const known = Object.keys(NOTIFICATION_EVENTS);
  checkUnique(ctx, n.events.map((e, i) => ({ name: e.eventKey, path: `notifications/events${at(e.eventKey, i)}/eventKey` })), KIND_LABELS.notificationEvent);
  n.events.forEach((e, i) => {
    const p = `notifications/events${at(e.eventKey, i)}`;
    const expected = (NOTIFICATION_EVENTS as Record<string, string>)[e.eventKey];
    if (expected === undefined) ctx.add('N01_NOTIFICATION_UNKNOWN_EVENT', `${p}/eventKey`, { event: e.eventKey, known: known.join(', ') });
    else if (e.recipientSelector !== expected) ctx.add('N02_NOTIFICATION_RECIPIENT', `${p}/recipientSelector`, { event: e.eventKey, expected, recipient: e.recipientSelector });
    if (e.channels.length === 0) ctx.add('N03_NOTIFICATION_UNSUPPORTED', `${p}/channels`, { detail: DETAILS.noChannel });
    e.channels.forEach((c, j) => { if (c !== NOTIFICATION_CHANNEL) ctx.add('N03_NOTIFICATION_UNSUPPORTED', `${p}/channels[#${j}]`, { detail: DETAILS.emailChannel }); });
    checkLabel(ctx, e.templateKey, `${p}/templateKey`);
  });
  if (n.templates.length) ctx.add('N03_NOTIFICATION_UNSUPPORTED', 'notifications/templates', { detail: DETAILS.templatesNotEmpty });
}
