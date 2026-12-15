// F17-4: the days and people of the visit statistics, pure. Days are YYYY-MM-DD strings worked out in UTC (period.ts).
import { subtreeOf } from '../security/hierarchy';
import type { OrgChart } from '../security/hierarchy';
import { dayTime } from './period';

const MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The day `n` days before `day` (undefined for a day that is not a calendar day). */
export function daysBefore(day: string, n: number): string | undefined {
  const t = dayTime(day);
  return t === undefined ? undefined : iso(t - n * MS);
}

/** Whole days from `from` to `to` (negative when `from` is later); undefined unless both are calendar days. */
export function daysBetween(from: string, to: string): number | undefined {
  const a = dayTime(from), b = dayTime(to);
  return a === undefined || b === undefined ? undefined : Math.round((b - a) / MS);
}

/** The last `n` months up to the month of `today`, oldest first ('YYYY-MM'), and the first day of the oldest. */
export function lastMonths(today: string, n: number): { from: string; months: string[] } | undefined {
  const t = dayTime(today);
  if (t === undefined || !Number.isInteger(n) || n < 1) return undefined;
  const d = new Date(t), months: string[] = [];
  for (let i = n - 1; i >= 0; i--) months.push(iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).slice(0, 7));
  return { from: `${months[0]}-01`, months };
}

/** The people of a unit and every unit below it, by the org chart (sorted, each once). */
export function membersUnder(chart: OrgChart | undefined, unitId: string): string[] {
  if (!chart || !chart.units.some(u => u.id === unitId)) return [];
  const units = new Set(subtreeOf(chart, unitId));
  return [...new Set(chart.members.filter(m => units.has(m.unitId)).map(m => m.userId))].sort();
}
