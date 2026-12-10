// F15-6: the ERP's return slips on the account screen, beside the CRM's own return records. Whoever can read the account
// reads its slips (by the account's ERP code and the caller's company code); a company with `return_erp_rows` off gets
// none. "Add a note" finds or makes the return record that points at a slip (erp_ref), with the slip's lines copied, so
// comments and files go on a normal CRM record. The slip itself is never changed: the ERP owns it.
import { featureOnFor } from '@dio-crm/contracts/metadata';
import { matchesPredicate } from '@dio-crm/engine';
import { ErpReturns } from '../../database/crm-erp-returns';
import type { ErpReturnLine, ErpReturnSlip } from '../../database/crm-erp-returns';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { recordTx } from '../../database/crm-obj-store';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export const ERP_RETURNS_FEATURE = 'return_erp_rows';
const ID = /^[1-9][0-9]{0,14}$/;
const MOV = /^[A-Za-z0-9_-]{1,20}$/;
const RETURNS = 'return_request', ITEMS = 'return_item';
export interface ErpSlipView extends ErpReturnSlip { recordId?: string }
export interface ErpReturnsView { enabled: boolean; erpCode: string | null; items: ErpSlipView[] }

export class EngineErpReturns {
  constructor(private readonly records: EngineRecords, private readonly db: MetaTransactional, private readonly rows = new ErpReturns()) {}

  /** The account inside the caller's access, its ERP code, and whether the caller's company reads ERP slips. */
  private async account(caller: Caller, rawId: string) {
    if (!ID.test(rawId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const opened = await this.records.open(caller, 'account');
    const found = await this.records.store.get(opened.shape, opened.scope, opened.predicate, Number(rawId));
    if (!found || !matchesPredicate(opened.predicate, found.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const model = opened.current.model, co = opened.caller.companyCode;
    const named = (model.bundle.features?.items ?? []).some(f => f.key === ERP_RETURNS_FEATURE);
    const enabled = Boolean(co) && named && featureOnFor(model.bundle.features, ERP_RETURNS_FEATURE, co);
    const raw = found.values[model.field('account', 'erp_code')?.key ?? 'erp_code'];
    const erpCode = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    return { id: rawId, co: co ?? '', enabled, erpCode };
  }

  /** The CRM return records of the account that point at a slip, as the caller sees them: slip number to record id. */
  private async linked(caller: Caller, accountId: string, all = false): Promise<Map<string, string>> {
    const o = await this.records.open(caller, RETURNS);
    const ref = o.current.model.field(RETURNS, 'erp_ref')?.key ?? 'erp_ref';
    const predicate = all ? { kind: 'all' as const } : o.predicate;
    const found = await this.records.store.list(o.shape, o.scope, predicate, { limit: 500, offset: 0 },
      { equals: { field: o.current.model.field(RETURNS, 'account')?.key ?? 'account', value: accountId }, filter: { op: 'not', arg: { op: 'isEmpty', field: ref } } });
    const out = new Map<string, string>();
    for (const r of found) if ((all || matchesPredicate(o.predicate, r.values)) && typeof r.values[ref] === 'string') out.set(r.values[ref] as string, String(r.id));
    return out;
  }

  async list(caller: Caller, accountId: string): Promise<ErpReturnsView> {
    const a = await this.account(caller, accountId);
    if (!a.enabled || !a.erpCode) return { enabled: a.enabled, erpCode: a.erpCode, items: [] };
    const slips = await this.db.transaction(q => this.rows.slips(q, a.co, a.erpCode!));
    const links = slips.length ? await this.linked(caller, a.id).catch(() => new Map<string, string>()) : new Map<string, string>();
    return { enabled: true, erpCode: a.erpCode, items: slips.map(s => ({ ...s, ...(links.has(s.movNo) ? { recordId: links.get(s.movNo) } : {}) })) };
  }

  async lines(caller: Caller, accountId: string, movNo: string): Promise<{ movNo: string; items: ErpReturnLine[] }> {
    const a = await this.slipOf(caller, accountId, movNo);
    return { movNo, items: a.lines };
  }

  private async slipOf(caller: Caller, accountId: string, movNo: string) {
    if (!MOV.test(movNo)) throw new EngineApiError(404, 'ERP_RETURN_NOT_FOUND');
    const a = await this.account(caller, accountId);
    if (!a.enabled || !a.erpCode) throw new EngineApiError(404, 'ERP_RETURN_NOT_FOUND');
    const lines = await this.db.transaction(q => this.rows.lines(q, a.co, a.erpCode!, movNo));
    if (!lines.length) throw new EngineApiError(404, 'ERP_RETURN_NOT_FOUND');
    return { ...a, lines };
  }

  /** erp_ref and from_erp are read-only on screens (the ERP fills them): written here, on the record just made, by the server. */
  private async markFromErp(caller: Caller, id: string, movNo: string) {
    const o = await this.records.open(caller, RETURNS, 'edit');
    const field = (name: string) => o.current.model.field(RETURNS, name)?.key ?? name;
    await this.db.transaction(async q => {
      const tx = recordTx(q, this.records.now()), before = await tx.getForUpdate(o.shape, o.scope, o.writePredicate, Number(id));
      if (!before) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
      await tx.update(o.shape, o.scope, before, { ...before.values, [field('erp_ref')]: movNo, [field('from_erp')]: true });
    });
  }

  /** Finds the caller's record for the slip, or makes one (kind RETURN, received on the slip's date, lines copied). */
  async link(caller: Caller, accountId: string, movNo: string): Promise<{ id: string; created: boolean; object: string }> {
    const a = await this.slipOf(caller, accountId, movNo);
    const seen = (await this.linked(caller, a.id)).get(movNo);
    if (seen) return { id: seen, created: false, object: RETURNS };
    if ((await this.linked(caller, a.id, true)).has(movNo)) throw new EngineApiError(409, 'ERP_RETURN_LINKED');
    const slip = (await this.db.transaction(q => this.rows.slips(q, a.co, a.erpCode!))).find(s => s.movNo === movNo);
    const made = await this.records.create(caller, RETURNS, {
      name: `ERP ${movNo}`, account: a.id, kind: 'RETURN', reason: 'OTHER', received_on: slip?.outDate ?? this.records.now().toISOString().slice(0, 10),
      ...(slip?.kindName ? { description: [slip.kindName, slip.payName].filter(Boolean).join(' / ') } : {}),
    });
    await this.markFromErp(caller, String(made.id), movNo);
    const rows = a.lines.slice(0, 100).map(l => ({ values: { item_name: [l.itemName, l.model].filter(Boolean).join(' / ').slice(0, 200) || l.itemCode || movNo,
      quantity: l.quantity && Number(l.quantity) !== 0 ? Math.abs(Number(l.quantity)) : 1 } }));
    if (rows.length) await this.records.lines(caller, RETURNS, String(made.id), ITEMS, { rows, removed: [] });
    return { id: String(made.id), created: true, object: RETURNS };
  }
}
