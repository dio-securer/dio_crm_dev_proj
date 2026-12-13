// F17-3: the home screen's targets and results for one period: the company's target against the company's result, the
// caller's own allocation against their own result, and the units ranked by how much of their target they reached.
import type { OrgChart } from '../security/hierarchy';
import { actualsOf, unitsSeenBy } from './actuals';
import type { OwnerAmount } from './actuals';
import type { TargetPeriod } from './period';

export type TargetLevel = 'COMPANY' | 'UNIT' | 'USER';
export interface TargetRow { id: string; name: string; level: TargetLevel; unitId: string | null; userId: string | null; amount: number }
export interface Achieved { target: number | null; actual: number; rate: number | null; targetId: string | null }
export interface UnitLine extends Achieved { unitId: string; name: string; rank: number }
export interface TargetSummary { period: TargetPeriod; company: Achieved; me: Achieved & { userId: string }; units: UnitLine[] }

/** Percent of the target reached, one decimal; none without a target above zero. */
export const rateOf = (actual: number, target: number | null): number | null =>
  target === null || !(target > 0) ? null : Math.round((actual / target) * 1000) / 10;
const achieved = (row: TargetRow | undefined, actual: number): Achieved =>
  ({ target: row ? row.amount : null, actual, rate: rateOf(actual, row ? row.amount : null), targetId: row ? row.id : null });

export interface SummaryInput {
  period: TargetPeriod;
  /** The targets of this period (the data layer picks them); one per subject, as `uniqueKeys` keeps them. */
  targets: readonly TargetRow[];
  rows: readonly OwnerAmount[];
  chart?: OrgChart;
  userId: string;
  /** Sees every unit of the ranking (a target manager); otherwise the units they head and their own. */
  allUnits: boolean;
}

export function targetSummary(input: SummaryInput): TargetSummary {
  const actuals = actualsOf(input.rows, input.chart);
  const company = input.targets.find(t => t.level === 'COMPANY');
  const mine = input.targets.find(t => t.level === 'USER' && t.userId === input.userId);
  const ranked = input.targets.filter(t => t.level === 'UNIT' && t.unitId)
    .map(t => ({ ...achieved(t, actuals.byUnit.get(t.unitId!) ?? 0), unitId: t.unitId!, name: t.name }))
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.actual - a.actual || (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0))
    .map((u, i) => ({ ...u, rank: i + 1 }));
  const seen = unitsSeenBy(input.chart, input.userId, input.allUnits);
  return {
    period: input.period,
    company: achieved(company, actuals.total),
    me: { ...achieved(mine, actuals.byUser.get(input.userId) ?? 0), userId: input.userId },
    units: ranked.filter(u => seen === 'all' || seen.has(u.unitId)),
  };
}
