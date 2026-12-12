// F17-4: visit statistics from the engine activities. A visit is an activity of one of the company's visit types (settings
// `visit_activity_types`), with an OUT time when `visit_requires_out` says so, on its activity date. The statistics count
// only the activities the caller may read; the idle accounts are the accounts the caller may read whose last visit (by
// anyone) is older than the cutoff, or that have none; the monthly counts are those of one account the caller may read.
import type { AccessPredicate } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import { ObjectShape, columnFor, quote, tableOf } from './crm-obj-names';
import { ListQuery, RecordScope, scopedWhere } from './crm-obj-sql';
import { dateParam } from './sql-params';

export interface VisitRule { types: readonly string[]; requiresOut: boolean }
export interface VisitRow { owner: string | null; visits: number; accounts: number; avgStay: number | null; lastVisit: string | null }
export interface IdleRow { id: string; name: string | null; owner: string | null; grade: string | null; lastVisit: string | null }
export interface Shapes { activity: ObjectShape; account: ObjectShape }

const col = (shape: ObjectShape, key: string) => {
  const f = shape.fields.find(x => x.key === key);
  if (!f) throw new Error(`CRM_VISIT_UNKNOWN_FIELD ${shape.key}.${key}`);
  return quote(columnFor(shape, f));
};
const day = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The visit condition on the activity table (no company or access condition), with its parameters (prefix v). */
function visitCondition(activity: ObjectShape, rule: VisitRule, upTo: string, from?: string): { text: string; params: Record<string, unknown> } {
  const params: Record<string, unknown> = { vto: dateParam(upTo) };
  const types = rule.types.map((t, i) => { params[`vt${i}`] = t; return `@vt${i}`; });
  const date = col(activity, 'activity_date');
  const parts = [types.length ? `${col(activity, 'activity_type')} IN (${types.join(', ')})` : '1 = 0', `${date} IS NOT NULL`, `${date} <= @vto`];
  if (rule.requiresOut) parts.push(`${col(activity, 'out_at')} IS NOT NULL`);
  if (from !== undefined) { params.vfrom = dateParam(from); parts.push(`${date} >= @vfrom`); }
  return { text: parts.join(' AND '), params };
}

/** Accounts of a grade (acc_rating), as a condition on an account id column of text. */
function gradeCondition(s: Shapes, grade: string | undefined, accountColumn: string): string {
  return grade === undefined ? '' : ` AND ${accountColumn} IN (SELECT CAST("id" AS VARCHAR(100)) FROM ${quote(tableOf(s.account))} WHERE "company_id" = @company AND ${col(s.account, 'acc_rating')} = @vgrade)`;
}

/** Visits per owner in [from, to], and the same over everyone (owner undefined in `total`). */
export async function visitStats(query: MetaQuery, s: Shapes, scope: RecordScope, predicate: AccessPredicate, rule: VisitRule,
  p: { from: string; to: string; grade?: string; filter?: ListQuery['filter'] }): Promise<{ rows: VisitRow[]; total: Omit<VisitRow, 'owner'> }> {
  const where = scopedWhere(s.activity, scope, predicate, p.filter ? { filter: p.filter } : {}), visit = visitCondition(s.activity, rule, p.to, p.from);
  const inner = `SELECT ${col(s.activity, 'owner_name')} AS owner, ${col(s.activity, 'account')} AS account, ${col(s.activity, 'stay_minutes')} AS stay,
    ${col(s.activity, 'activity_date')} AS day FROM ${quote(tableOf(s.activity))} WHERE ${where.text} AND ${visit.text}${gradeCondition(s, p.grade, col(s.activity, 'account'))}`;
  const params = { ...where.params, ...visit.params, ...(p.grade !== undefined ? { vgrade: p.grade } : {}) };
  const measures = 'COUNT(*) AS visits, COUNT(DISTINCT v.account) AS accounts, AVG(v.stay) AS avg_stay, MAX(v.day) AS last_visit';
  const of = (r: Record<string, unknown>) => ({ visits: Number(r.visits ?? 0), accounts: Number(r.accounts ?? 0),
    avgStay: num(r.avg_stay) === null ? null : Math.round(num(r.avg_stay)! * 10) / 10, lastVisit: day(r.last_visit) });
  const rows = (await query(`SELECT v.owner AS owner, ${measures} FROM (${inner}) v GROUP BY v.owner`, params)).recordset
    .map(r => ({ owner: r.owner === null || r.owner === '' ? null : String(r.owner), ...of(r) }));
  const [all] = (await query(`SELECT ${measures} FROM (${inner}) v`, params)).recordset;
  return { rows, total: of(all ?? {}) };
}

/** The readable accounts (narrowed by `filter`) not visited since `cutoff`, oldest visit first and never-visited before them. */
export async function idleAccounts(query: MetaQuery, s: Shapes, scope: RecordScope, predicate: AccessPredicate, rule: VisitRule,
  p: { cutoff: string; today: string; grade?: string; filter?: ListQuery['filter']; limit: number }): Promise<{ total: number; items: IdleRow[] }> {
  const where = scopedWhere(s.account, scope, predicate, p.filter ? { filter: p.filter } : {}), visit = visitCondition(s.activity, rule, p.today);
  const account = col(s.activity, 'account');
  const grade = p.grade === undefined ? '' : ` AND ${col(s.account, 'acc_rating')} = @vgrade`;
  const from = `FROM (SELECT "id", ${col(s.account, 'name')} AS name, ${col(s.account, 'owner_name')} AS owner, ${col(s.account, 'acc_rating')} AS grade
      FROM ${quote(tableOf(s.account))} WHERE ${where.text}${grade}) a
    LEFT JOIN (SELECT ${account} AS account, MAX(${col(s.activity, 'activity_date')}) AS last FROM ${quote(tableOf(s.activity))}
      WHERE "company_id" = @company AND ${account} IS NOT NULL AND ${visit.text} GROUP BY ${account}) l ON l.account = CAST(a."id" AS VARCHAR(100))
    WHERE l.last IS NULL OR l.last < @vcutoff`;
  const params = { ...where.params, ...visit.params, vcutoff: dateParam(p.cutoff), vlimit: p.limit, ...(p.grade !== undefined ? { vgrade: p.grade } : {}) };
  const [count] = (await query(`SELECT COUNT(*) AS n ${from}`, params)).recordset;
  const items = (await query(`SELECT a."id" AS id, a.name AS name, a.owner AS owner, a.grade AS grade, l.last AS last ${from}
    ORDER BY l.last ASC NULLS FIRST, a."id" OFFSET 0 ROWS FETCH NEXT @vlimit ROWS ONLY`, params)).recordset
    .map(r => ({ id: String(r.id), name: r.name === null ? null : String(r.name), owner: r.owner === null || r.owner === '' ? null : String(r.owner),
      grade: r.grade === null || r.grade === '' ? null : String(r.grade), lastVisit: day(r.last) }));
  return { total: Number(count?.n ?? 0), items };
}

/** Visits to one account per month ('YYYY-MM') from `from` to `to`. */
export async function accountMonthlyVisits(query: MetaQuery, activity: ObjectShape, companyId: number, accountId: string, rule: VisitRule,
  p: { from: string; to: string }): Promise<Map<string, number>> {
  const visit = visitCondition(activity, rule, p.to, p.from), date = col(activity, 'activity_date');
  const r = await query(`SELECT to_char(${date}, 'YYYY-MM') AS month, COUNT(*) AS visits FROM ${quote(tableOf(activity))}
    WHERE "company_id" = @company AND ${col(activity, 'account')} = @vaccount AND ${visit.text} GROUP BY to_char(${date}, 'YYYY-MM')`,
  { company: companyId, vaccount: accountId, ...visit.params });
  return new Map(r.recordset.map(x => [String(x.month), Number(x.visits)]));
}
