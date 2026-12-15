// F17: shapes of the home screen (targets and results) and the visit statistics, and what the host gives them. The
// screens know nothing about the network or the router, as the record screens (types.ts).
import type { EngineUiModel } from './types';

export interface Achieved { target: number | null; actual: number; rate: number | null; targetId: string | null }
export interface TargetSummaryView {
  period: { type: 'MONTH' | 'QUARTER'; from: string; to: string; days: number; daysLeft: number };
  company: Achieved; me: Achieved & { userId: string };
  units: (Achieved & { unitId: string; name: string; rank: number })[];
  basis: string; asOf: string | null;
}
export interface VisitMeasures { visits: number; accounts: number; avgStay: number | null; lastVisit: string | null }
export interface VisitStatsView {
  from: string; to: string; total: VisitMeasures; units: { id: string; label: string }[];
  rows: (VisitMeasures & { owner: string | null; ownerName: string | null; unitId: string | null })[];
}
export interface IdleAccountsView {
  days: number; cutoff: string; total: number;
  items: { id: string; name: string | null; owner: string | null; ownerName: string | null; grade: string | null; lastVisit: string | null; daysSince: number | null }[];
}
export interface MonthlyVisits { months: { month: string; visits: number }[] }

/** Query values as the API takes them (empty values are left out by the host). */
export type InsightQuery = Record<string, string>;
export interface InsightClient {
  model(object: string, locale: string): Promise<EngineUiModel>;
  targets(query: InsightQuery): Promise<TargetSummaryView>;
  visitStats(query: InsightQuery): Promise<VisitStatsView>;
  idleAccounts(query: InsightQuery): Promise<IdleAccountsView>;
}
/** Where a screen sends the user: a record, an object's list, the visit statistics or the idle accounts (mine only). */
export type InsightPlace = { kind: 'record'; object: string; id: string } | { kind: 'list'; object: string } | { kind: 'visits' } | { kind: 'idle'; mine?: boolean };

/** `{name}` placeholders filled in. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce((t, [k, v]) => t.split(`{${k}}`).join(String(v)), text);
export const numberText = (locale: string, v: number | null | undefined, digits = 0): string =>
  v === null || v === undefined ? '-' : new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v);
/** A rate as a bar width: 0 to 100. */
export const barWidth = (rate: number | null): number => (rate === null || !Number.isFinite(rate) ? 0 : Math.max(0, Math.min(100, rate)));
export const textFor = (model: Pick<EngineUiModel, 'texts'>, prefix: string) => (name: string): string => model.texts[`${prefix}.${name}`] ?? `${prefix}.${name}`;
