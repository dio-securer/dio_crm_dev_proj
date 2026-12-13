// F17-3: the period of a sales target. A month or a quarter, named by its first day; any day inside it names the same
// period. Calendar days only, as YYYY-MM-DD strings, worked out in UTC so a day never shifts with the server's zone.
export const TARGET_PERIOD_TYPES = ['MONTH', 'QUARTER'] as const;
export type TargetPeriodType = (typeof TARGET_PERIOD_TYPES)[number];
export interface TargetPeriod {
  type: TargetPeriodType;
  /** First and last day, both inside the period. */
  from: string;
  to: string;
  /** Days in the period, and days left counting today (0 once it is over, all of them before it starts). */
  days: number;
  daysLeft: number;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The day as a UTC time, or undefined when it is not a real calendar day. */
export function dayTime(day: string): number | undefined {
  const m = DAY.exec(day);
  if (!m) return undefined;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return iso(t) === day ? t : undefined;
}

export const isPeriodType = (v: unknown): v is TargetPeriodType => typeof v === 'string' && (TARGET_PERIOD_TYPES as readonly string[]).includes(v);

/** The period of this type that holds `day`, seen from `today`. Undefined for a day that is not a calendar day. */
export function periodOf(type: TargetPeriodType, day: string, today: string): TargetPeriod | undefined {
  const t = dayTime(day), now = dayTime(today);
  if (t === undefined || now === undefined) return undefined;
  const d = new Date(t), year = d.getUTCFullYear();
  const firstMonth = type === 'MONTH' ? d.getUTCMonth() : Math.floor(d.getUTCMonth() / 3) * 3;
  const from = Date.UTC(year, firstMonth, 1), to = Date.UTC(year, firstMonth + (type === 'MONTH' ? 1 : 3), 1) - MS;
  const days = Math.round((to - from) / MS) + 1;
  const daysLeft = now < from ? days : now > to ? 0 : Math.round((to - now) / MS) + 1;
  return { type, from: iso(from), to: iso(to), days, daysLeft };
}
