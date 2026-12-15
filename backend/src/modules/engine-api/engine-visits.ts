// F17-4: visit statistics, idle accounts and an account's monthly visits. What counts as a visit, and after how many days an
// account is idle, are the company's settings (settings.json visit_activity_types, visit_requires_out, visit_idle_days).
// Every answer is narrowed by row access: the statistics to the activities the caller reads, the idle list to the accounts
// the caller reads, the monthly counts to an account the caller reads (404 otherwise).
import { settingFor } from '@dio-crm/contracts/metadata';
import { canAction, daysBefore, daysBetween, lastMonths, membersUnder, orgChartFromMetadata, unitsSeenBy, userKey } from '@dio-crm/engine';
import type { OrgChart } from '@dio-crm/engine';
import type { Condition } from '../../database/crm-obj-filter';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { accountMonthlyVisits, idleAccounts, visitStats } from '../../database/crm-visit-stats';
import type { VisitRule } from '../../database/crm-visit-stats';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { MANAGE, TARGETS } from './engine-targets';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Za-z0-9_.-]{1,100}$/;
const MAX_SPAN = 366, MAX_IDLE = 200, MONTHS = 12;
type Q = Record<string, unknown>;

const opt = (v: unknown, re: RegExp) => {
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || !re.test(v)) throw new EngineApiError(400, 'BAD_QUERY');
  return v;
};

export class EngineVisits {
  constructor(private readonly records: EngineRecords, private readonly db: MetaTransactional) {}

  private today() { return this.records.now().toISOString().slice(0, 10); }

  private async setup(caller: Caller, object: string) {
    const opened = await this.records.open(caller, object);
    const model = opened.current.model, me = opened.caller, code = me.companyCode;
    const types = settingFor(model.bundle.settings, 'visit_activity_types', code);
    const rule: VisitRule = { types: Array.isArray(types) ? types.map(String) : ['VISIT'], requiresOut: settingFor(model.bundle.settings, 'visit_requires_out', code) !== false };
    const idle = settingFor(model.bundle.settings, 'visit_idle_days', code);
    const chart: OrgChart | undefined = (await this.records.charts?.approved(me.companyId)) ?? orgChartFromMetadata(model.bundle, me.companyId);
    const grants = me.actor.grants, all = me.actor.permissions.includes(MANAGE) || (grants !== undefined && canAction(grants, MANAGE));
    const shapes = { activity: await opened.current.shape('activity'), account: await opened.current.shape('account') };
    return { opened, me, rule, idleDays: typeof idle === 'number' ? idle : 30, chart, all, shapes };
  }

  /** The owners a unit or user filter names (undefined: no filter), refused when it names nobody. */
  private owners(chart: OrgChart | undefined, unit: string | undefined, user: string | undefined): Condition | undefined {
    if (user !== undefined) return { op: 'in', field: 'owner_name', value: [user] };
    if (unit === undefined) return undefined;
    const people = membersUnder(chart, unit);
    return { op: 'in', field: 'owner_name', value: people.length ? people : ['-'] };
  }

  private async names(companyId: number, ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    const found = wanted.length && this.records.people ? await this.records.people.names(companyId, wanted) : new Map<string, string>();
    return (id: string | null) => (id ? found.get(userKey(id)) ?? id : null);
  }

  /** Units the caller may pick, named by their newest unit target (or their id). */
  private async units(caller: Caller, chart: OrgChart | undefined, userId: string, all: boolean) {
    const seen = unitsSeenBy(chart, userId, all), ids = seen === 'all' ? (chart?.units ?? []).map(u => u.id) : [...seen];
    const label = new Map<string, { name: string; start: string }>();
    try {
      const t = await this.records.open(caller, TARGETS);
      const rows = await this.records.store.list(t.shape, t.scope, t.predicate, { limit: 500, offset: 0 }, { filter: { op: 'eq', field: 'level', value: 'UNIT' } });
      for (const r of rows) {
        const id = String(r.values.unit_id ?? ''), start = String(r.values.period_start ?? ''), name = String(r.values.name ?? '');
        if (id && name && (!label.has(id) || label.get(id)!.start < start)) label.set(id, { name, start });
      }
    } catch { /* no target access: ids only */ }
    return ids.sort().map(id => ({ id, label: label.get(id)?.name ?? id }));
  }

  async stats(caller: Caller, query: Q) {
    const today = this.today();
    const from = opt(query.from, DAY) ?? `${today.slice(0, 7)}-01`, to = opt(query.to, DAY) ?? today;
    const span = daysBetween(from, to);
    if (span === undefined || span < 0 || span > MAX_SPAN) throw new EngineApiError(400, 'BAD_PERIOD');
    const unit = opt(query.unit, CODE), user = opt(query.user, CODE), grade = opt(query.grade, CODE);
    const s = await this.setup(caller, 'activity'), { opened, me } = s;
    const filter = this.owners(s.chart, unit, user);
    const { rows, total } = await this.db.transaction(q => visitStats(q, s.shapes, opened.scope, opened.predicate, s.rule, { from, to, grade, filter }));
    const name = await this.names(me.companyId, rows.map(r => r.owner));
    const unitOf = new Map((s.chart?.members ?? []).map(m => [m.userId, m.unitId]));
    return { from, to, rule: s.rule, total, units: await this.units(caller, s.chart, me.actor.userId, s.all),
      rows: rows.map(r => ({ ...r, ownerName: name(r.owner), unitId: r.owner ? unitOf.get(r.owner) ?? null : null }))
        .sort((a, b) => b.visits - a.visits || String(a.owner).localeCompare(String(b.owner))) };
  }

  async idle(caller: Caller, query: Q) {
    const today = this.today();
    const unit = opt(query.unit, CODE), grade = opt(query.grade, CODE), mine = query.mine === 'true' || query.mine === true;
    const user = mine ? caller.actor.userId : opt(query.user, CODE);
    const limit = query.limit === undefined ? 50 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_IDLE) throw new EngineApiError(400, 'BAD_QUERY');
    const s = await this.setup(caller, 'account'), { opened, me } = s;
    const daysGiven = query.days === undefined ? s.idleDays : Number(query.days);
    if (!Number.isInteger(daysGiven) || daysGiven < 1 || daysGiven > 3650) throw new EngineApiError(400, 'BAD_QUERY');
    const cutoff = daysBefore(today, daysGiven)!;
    const page = await this.db.transaction(q => idleAccounts(q, s.shapes, opened.scope, opened.predicate, s.rule,
      { cutoff, today, grade, filter: this.owners(s.chart, unit, user), limit }));
    const name = await this.names(me.companyId, page.items.map(r => r.owner));
    return { days: daysGiven, cutoff, total: page.total,
      items: page.items.map(r => ({ ...r, ownerName: name(r.owner), daysSince: r.lastVisit ? daysBetween(r.lastVisit, today) ?? null : null })) };
  }

  async monthly(caller: Caller, accountId: string) {
    if (!/^[1-9][0-9]{0,14}$/.test(accountId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    await this.records.get(caller, 'account', accountId);
    const today = this.today(), span = lastMonths(today, MONTHS)!;
    const s = await this.setup(caller, 'activity');
    const counts = await this.db.transaction(q => accountMonthlyVisits(q, s.shapes.activity, s.me.companyId, accountId, s.rule, { from: span.from, to: today }));
    return { months: span.months.map(month => ({ month, visits: counts.get(month) ?? 0 })) };
  }
}


