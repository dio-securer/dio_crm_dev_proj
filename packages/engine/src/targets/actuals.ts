// F17-3: who achieved what. The data layer answers amounts per owner (a user id, or null for a row without an owner);
// here they become per user, per unit (the unit and every unit below it, by the org chart) and the company total.
// Pure; no rounding: the amounts are added as given.
import { subtreeOf } from '../security/hierarchy';
import type { OrgChart } from '../security/hierarchy';

export interface OwnerAmount { owner: string | null; amount: number }
export interface Actuals { total: number; byUser: Map<string, number>; byUnit: Map<string, number> }

export function actualsOf(rows: readonly OwnerAmount[], chart?: OrgChart): Actuals {
  const byUser = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    const amount = Number.isFinite(r.amount) ? r.amount : 0;
    total += amount;
    if (r.owner) byUser.set(r.owner, (byUser.get(r.owner) ?? 0) + amount);
  }
  const byUnit = new Map<string, number>();
  if (chart) {
    const unitOf = new Map(chart.members.map(m => [m.userId, m.unitId]));
    const direct = new Map<string, number>();
    for (const [user, amount] of byUser) {
      const unit = unitOf.get(user);
      if (unit !== undefined) direct.set(unit, (direct.get(unit) ?? 0) + amount);
    }
    for (const u of chart.units) byUnit.set(u.id, subtreeOf(chart, u.id).reduce((n, id) => n + (direct.get(id) ?? 0), 0));
  }
  return { total, byUser, byUnit };
}

/** The units whose rows an actor sees in the ranking: all of them, or the units they head (with those below) and their own. */
export function unitsSeenBy(chart: OrgChart | undefined, userId: string, all: boolean): Set<string> | 'all' {
  if (all) return 'all';
  const seen = new Set<string>();
  if (!chart) return seen;
  for (const u of chart.units) if (u.headUserId === userId) for (const id of subtreeOf(chart, u.id)) seen.add(id);
  const own = chart.members.find(m => m.userId === userId)?.unitId;
  if (own !== undefined) seen.add(own);
  return seen;
}
