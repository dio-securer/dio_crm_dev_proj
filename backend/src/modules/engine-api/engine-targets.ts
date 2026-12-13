// F17-3: the home screen's sales targets and results for one period. Whoever may read targets reads the company's target
// and result, their own allocation and result, and the unit ranking (target managers every unit; others the units they
// head and their own). The result comes from the source the company's setting names (settings.json target_actual_basis).
import { settingFor } from '@dio-crm/contracts/metadata';
import type { TargetActualBasis } from '@dio-crm/contracts/metadata';
import { canAction, isPeriodType, orgChartFromMetadata, periodOf, targetSummary } from '@dio-crm/engine';
import type { OwnerAmount, TargetLevel, TargetRow, TargetSummary } from '@dio-crm/engine';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { erpSalesByOwner, recordsByOwner } from '../../database/crm-target-actuals';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export const TARGETS = 'sales_target';
export const MANAGE = 'sales_target.manage';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TARGETS = 500;
export interface TargetsAnswer extends TargetSummary { basis: TargetActualBasis; asOf: string | null }

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export class EngineTargets {
  constructor(private readonly records: EngineRecords, private readonly db: MetaTransactional) {}

  /** `type` MONTH (default) or QUARTER; `day` any day of the period and `today` the caller's day (both default to today, UTC). */
  async summary(caller: Caller, query: Record<string, unknown>): Promise<TargetsAnswer> {
    const now = this.records.now().toISOString().slice(0, 10);
    const day = query.day === undefined ? now : query.day, today = query.today === undefined ? now : query.today;
    const type = query.type === undefined ? 'MONTH' : query.type;
    if (!isPeriodType(type) || typeof day !== 'string' || !DAY.test(day) || typeof today !== 'string' || !DAY.test(today)) throw new EngineApiError(400, 'BAD_PERIOD');
    const period = periodOf(type, day, today);
    if (!period) throw new EngineApiError(400, 'BAD_PERIOD');
    const opened = await this.records.open(caller, TARGETS);
    const { current, shape, scope, predicate } = opened, model = current.model, me = opened.caller;
    const field = (name: string) => model.field(TARGETS, name)?.key ?? name;
    const found = await this.records.store.list(shape, scope, predicate, { limit: MAX_TARGETS, offset: 0 }, {
      filter: { op: 'all', args: [{ op: 'eq', field: field('period_type'), value: type },
        { op: 'gte', field: field('period_start'), value: period.from }, { op: 'lte', field: field('period_start'), value: period.to }] } });
    const targets: TargetRow[] = found.map(r => ({ id: String(r.id), name: text(r.values[field('name')]) ?? String(r.id), level: r.values[field('level')] as TargetLevel,
      unitId: text(r.values[field('unit_id')]), userId: text(r.values[field('user_id')]), amount: Number(r.values[field('amount')] ?? 0) }));
    const basis = (settingFor(model.bundle.settings, 'target_actual_basis', me.companyCode) ?? 'order_amount') as TargetActualBasis;
    const { rows, asOf } = await this.actuals(basis, current, me, period);
    const chart = (await this.records.charts?.approved(me.companyId)) ?? orgChartFromMetadata(model.bundle, me.companyId);
    const grants = me.actor.grants, allUnits = me.actor.permissions.includes(MANAGE) || (grants !== undefined && canAction(grants, MANAGE));
    return { ...targetSummary({ period, targets, rows, chart, userId: me.actor.userId, allUnits }), basis, asOf };
  }

  private async actuals(basis: TargetActualBasis, current: { shape(key: string): Promise<any> }, me: Caller, period: { from: string; to: string }): Promise<{ rows: OwnerAmount[]; asOf: string | null }> {
    if (basis === 'erp_sales') {
      const account = await current.shape('account');
      return this.db.transaction(q => erpSalesByOwner(q, account, me.companyId, me.companyCode ?? '', period));
    }
    const contract = basis === 'contract_amount', shape = await current.shape(contract ? 'contract' : 'order');
    const rows = await this.db.transaction(q => recordsByOwner(q, shape, me.companyId, period, contract
      ? { date: 'contract_date', amount: 'amount', owner: 'owner_name', only: { field: 'status', value: 'APPROVED' } }
      : { date: 'order_date', amount: 'item_total', owner: 'owner_name' }));
    return { rows, asOf: null };
  }
}
