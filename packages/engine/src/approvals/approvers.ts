// Who approves (F5-2): the head of the requester's unit in the org chart, step by step. Pure; no database.
// Rules (docs/framework/design/F5-approval.md, owner decision 1): ids compare without case and are returned in upper case;
// a requester not in the chart, a unit without a head, a requester heading their own unit with no head above, or a repeat
// is refused. Nothing climbs further than one unit up. A broken branch of the chart (duplicate unit, missing parent, cycle,
// a user in two units) is refused, as row access fails closed on it.
import type { ApprovalRoute } from '@dio-crm/contracts/metadata';
import { APPROVAL_SUPPORTED } from '@dio-crm/contracts/metadata';
import { checkOrgChart, subtreeOf, type OrgChart, type OrgUnit } from '../security/hierarchy';
import { routeSteps } from './policy';

export type ApproverRefusal = 'REQUESTER_NOT_IN_CHART' | 'BROKEN_CHART' | 'NO_HEAD' | 'NO_PARENT' | 'REPEATED_APPROVER' | 'UNSUPPORTED_STEP';
export interface ResolvedStep { stepNo: number; stepKey: string; approver: string; unitId: string }
export type ApproverResult = { ok: true; steps: ResolvedStep[] } | { ok: false; reason: ApproverRefusal; stepKey?: string };

/** One spelling of a user id for storing and comparing: upper case, trimmed. */
export const userKey = (id: string) => id.trim().toUpperCase();
export const sameUser = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && userKey(a) === userKey(b);

function brokenUnits(chart: OrgChart): Set<string> {
  const bad = new Set<string>();
  for (const i of checkOrgChart(chart)) if (i.code === 'DUPLICATE_UNIT' || i.code === 'UNKNOWN_PARENT' || i.code === 'CYCLE') for (const id of subtreeOf(chart, i.id)) bad.add(id);
  return bad;
}

/** The requester's unit: the unit they are a member of, or else (metadata charts list heads only as heads) the one unit they head. */
function requesterUnit(chart: OrgChart, requester: string): { unit?: OrgUnit; refusal?: ApproverRefusal } {
  const mine = chart.members.filter(m => sameUser(m.userId, requester));
  if (mine.length > 1) return { refusal: 'BROKEN_CHART' };
  const byId = new Map(chart.units.map(u => [u.id, u] as const));
  if (mine.length === 1) { const unit = byId.get(mine[0].unitId); return unit ? { unit } : { refusal: 'BROKEN_CHART' }; }
  const headed = chart.units.filter(u => sameUser(u.headUserId, requester));
  if (headed.length === 1) return { unit: headed[0] };
  return { refusal: headed.length > 1 ? 'BROKEN_CHART' : 'REQUESTER_NOT_IN_CHART' };
}

/**
 * The approver of every step of the route, fixed now and stored with the request (a later chart change does not move it).
 * `requester`: the head of the requester's unit, or when that is the requester, the head of the unit right above.
 * `next`: the head of the unit above the unit the previous step's approver was taken from.
 */
export function resolveApprovers(chart: OrgChart | undefined, requester: string, route: ApprovalRoute): ApproverResult {
  if (!chart) return { ok: false, reason: 'REQUESTER_NOT_IN_CHART' };
  const bad = brokenUnits(chart), byId = new Map(chart.units.map(u => [u.id, u] as const));
  const start = requesterUnit(chart, requester);
  if (!start.unit) return { ok: false, reason: start.refusal! };
  const steps: ResolvedStep[] = [];
  const seen = new Set<string>([userKey(requester)]);
  let previous: OrgUnit | undefined;
  for (const [i, step] of routeSteps(route).entries()) {
    const refuse = (reason: ApproverRefusal): ApproverResult => ({ ok: false, reason, stepKey: step.id });
    const approver = step.approvers[0];
    if (step.approvers.length !== 1 || approver.type !== APPROVAL_SUPPORTED.approverType || step.mode !== APPROVAL_SUPPORTED.mode) return refuse('UNSUPPORTED_STEP');
    let unit: OrgUnit | undefined;
    if (approver.key === 'requester' && i === 0) {
      unit = start.unit;
      if (unit.headUserId && sameUser(unit.headUserId, requester)) {
        if (unit.parentId === undefined) return refuse('NO_PARENT');
        unit = byId.get(unit.parentId);
      }
    } else if (approver.key === 'next' && previous) {
      if (previous.parentId === undefined) return refuse('NO_PARENT');
      unit = byId.get(previous.parentId);
    } else return refuse('UNSUPPORTED_STEP');
    if (!unit || bad.has(unit.id) || bad.has(start.unit.id)) return refuse('BROKEN_CHART');
    if (!unit.headUserId || !unit.headUserId.trim()) return refuse('NO_HEAD');
    const head = userKey(unit.headUserId);
    if (seen.has(head)) return refuse('REPEATED_APPROVER');
    seen.add(head);
    steps.push({ stepNo: i + 1, stepKey: step.id, approver: head, unitId: unit.id });
    previous = unit;
  }
  return steps.length ? { ok: true, steps } : { ok: false, reason: 'UNSUPPORTED_STEP' };
}
