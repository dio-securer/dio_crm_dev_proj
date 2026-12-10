// F16-6: the product records of a company filled from the ERP item master (relay table DMA100_CRM, its CRM copy in
// crm_erp_row). Pure: one ERP row -> the product values, and what a fill does with it. The item code is the link; an item
// the ERP deleted (flag D) or a full pass no longer found (gone) stays as a record but can no longer be ordered.
import type { RecordValue } from '../records/types';

export const PRODUCT_ERP_TABLE = 'DMA100_CRM';
export const PRODUCT_OBJECT = 'product';
/** The feature whose companies (features.json companyCodes) take the ERP item master. */
export const PRODUCT_FILL_FEATURE = 'erp_integration';

export interface ErpItem { data: Record<string, string | null>; flag: string | null; gone: boolean }

const text = (v: string | null | undefined, max: number): string | null => { const t = (v ?? '').trim(); return t ? t.slice(0, max) : null; };
const num = (v: string | null | undefined): number | null => { const n = Number(v); return v != null && v.trim() !== '' && Number.isFinite(n) ? n : null; };

/** The product values of one ERP item; undefined when the row has no item code. */
export function productOf(item: ErpItem): Record<string, RecordValue> | undefined {
  const d = item.data, code = text(d.itm_cd, 40);
  if (!code) return undefined;
  const removed = item.flag === 'D' || item.gone;
  return {
    name: text(d.itm_nm, 200) ?? code, item_code: code, model: text(d.model_cd, 80), spec: text(d.spec_size, 80),
    group1: text(d.grp1_nm, 100), group2: text(d.grp2_nm, 100), group3: text(d.grp3_nm, 100),
    order_group1: text(d.so_grp1_nm, 100), order_group2: text(d.so_grp2_nm, 100),
    orderable: !removed && (d.order_yn ?? '').trim().toUpperCase() === 'Y', discontinued: (d.end_yn ?? '').trim().toUpperCase() === 'Y',
    stock: num(d.st_qty), source: 'ERP',
  };
}

export type FillDecision = { kind: 'skip' } | { kind: 'create'; values: Record<string, RecordValue> } | { kind: 'update'; values: Record<string, RecordValue> };

/**
 * What the fill does with one item: a new record only for an item that can be ordered and is not discontinued (the
 * first fill would otherwise bring every old item); an existing record gets the fields that changed; nothing else.
 */
export function decideFill(item: ErpItem, existing: Record<string, RecordValue> | undefined): FillDecision {
  const values = productOf(item);
  if (!values) return { kind: 'skip' };
  if (!existing) return values.orderable === true && values.discontinued !== true ? { kind: 'create', values } : { kind: 'skip' };
  const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== 'item_code' && !same(existing[k], v)));
  return Object.keys(changed).length ? { kind: 'update', values: changed } : { kind: 'skip' };
}
const same = (a: RecordValue | undefined, b: RecordValue): boolean => (a ?? null) === b || (typeof b === 'number' && Number(a) === b);
