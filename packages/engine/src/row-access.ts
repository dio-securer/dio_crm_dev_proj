// Row-level access: which rows an actor may see. Pure; rules are ORed; no rule means no access (closed by default).
// accessPredicate gives the same answer as canAccessRow in a form a data layer can turn into a query (F2-4).

import type { RowAccessRule } from '@dio-crm/contracts/metadata';
import { canAction, type PermissionGrants } from './security/permissions';
/** The rule shape is the settings schema of access.json (contracts), so settings and evaluator cannot drift apart. */
export type { RowAccessRule };

export interface Actor {
  userId: string;
  /** Users whose rows this actor may see through a `members` rule (e.g. the actor's team). */
  memberIds?: readonly string[];
  /** Organization units whose rows this actor may see through a `unit` rule. */
  unitIds?: readonly string[];
  permissions: readonly string[];
  /** Membership roles of the token; profiles in metadata/security give permission sets by role (F2-7). */
  roles?: readonly string[];
  /** Users in the subtree of the units this actor heads (org chart, F2-7); read only by a `subtree` rule. */
  subtreeIds?: readonly string[];
  /** Object and field permissions (F2-7). Absent: the caller narrows nothing beyond row access (no source yet). */
  grants?: PermissionGrants;
}

export type Row = Readonly<Record<string, unknown>>;

export type AccessPredicate =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'anyOf'; terms: { field: string; values: string[] }[] };

/** The rule's permission comes from the token or (F15-3) from the permission sets of the settings (`actions`). */
function applies(rule: RowAccessRule, actor: Actor): boolean {
  if (rule.kind === 'none') return false;
  if (rule.permission === undefined || actor.permissions.includes(rule.permission)) return true;
  return actor.grants !== undefined && canAction(actor.grants, rule.permission);
}

/** F15-3: the rules that let an actor write what they show (every rule but the read-only ones). */
export function writeRules(rules: readonly RowAccessRule[]): RowAccessRule[] {
  return rules.filter(r => r.kind === 'none' || !r.readOnly);
}

function termOf(rule: RowAccessRule, actor: Actor): { field: string; values: string[] } | 'all' | undefined {
  if (!applies(rule, actor)) return undefined;
  switch (rule.kind) {
    case 'all': return rule.where ? { field: rule.where.field, values: [...rule.where.values] } : 'all';
    case 'own': return { field: rule.ownerField, values: [actor.userId] };
    case 'members': return { field: rule.ownerField, values: [...(actor.memberIds ?? [])] };
    case 'unit': return { field: rule.unitField, values: [...(actor.unitIds ?? [])] };
    case 'subtree': return { field: rule.ownerField, values: [...(actor.subtreeIds ?? [])] };
    default: return undefined;
  }
}

/**
 * A GUID id is the same id in either case, but the org chart (uppercase, as the JWT carries it) and older rows (often
 * lowercase) may spell it differently. A GUID-shaped value therefore stands for both spellings; other ids stay exact.
 * Mixed-case GUIDs are not matched (fails closed).
 */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function spellings(value: string): string[] {
  return GUID.test(value) ? [value.toUpperCase(), value.toLowerCase()] : [value];
}

export function accessPredicate(rules: readonly RowAccessRule[], actor: Actor): AccessPredicate {
  const merged = new Map<string, Set<string>>();
  for (const rule of rules) {
    const t = termOf(rule, actor);
    if (t === 'all') return { kind: 'all' };
    if (!t) continue;
    const set = merged.get(t.field) ?? new Set<string>();
    for (const v of t.values) for (const s of spellings(v)) set.add(s);
    merged.set(t.field, set);
  }
  const terms = [...merged].filter(([, set]) => set.size > 0).map(([field, set]) => ({ field, values: [...set].sort() }));
  return terms.some(() => true) ? { kind: 'anyOf', terms } : { kind: 'none' };
}

export function matchesPredicate(predicate: AccessPredicate, row: Row): boolean {
  if (predicate.kind !== 'anyOf') return predicate.kind === 'all';
  return predicate.terms.some(t => {
    const value = row[t.field];
    return typeof value === 'string' && t.values.includes(value);
  });
}

export function canAccessRow(rules: readonly RowAccessRule[], actor: Actor, row: Row): boolean {
  return matchesPredicate(accessPredicate(rules, actor), row);
}

export function filterRows<R extends Row>(rules: readonly RowAccessRule[], actor: Actor, rows: readonly R[]): R[] {
  const predicate = accessPredicate(rules, actor);
  return rows.filter(row => matchesPredicate(predicate, row));
}
