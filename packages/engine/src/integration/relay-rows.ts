// F13b-3: the receive interfaces (ERP -> CRM) the worker reads, and the key of a relay row. The keys are the primary keys
// seen on the relay DB (2026-12-10 structure check). Tables without a stamp column or a key (SDC100_DTL_CRM, LEB120_CRM)
// are left for the full pass of a later step.

/** everyMin: how often the table is read (the old relay schedule: items daily, the rest hourly). */
export interface ReceiveInterface { table: string; key: string[]; stamp: string; everyMin: number }

const DAY = 24 * 60, HOUR = 60;
const R = (everyMin: number, table: string, ...key: string[]): ReceiveInterface => ({ table, key, stamp: 'itrg_cdt', everyMin });
export const RECEIVE_INTERFACES: readonly ReceiveInterface[] = [
  R(DAY, 'DMA100_CRM', 'itm_cd'), R(DAY, 'DMG150_CRM', 'co_cd', 'sub_cd'), R(DAY, 'DMG900_CRM', 'co_cd', 'parent_itm', 'child_itm'),
  R(HOUR, 'SDE100_CRM', 'co_cd', 'cont_no', 'col_no'), R(HOUR, 'SDD100_CRM', 'co_cd', 'cont_no', 'sal_no'), R(HOUR, 'SDB150_CRM', 'co_cd', 'so_no', 'so_sq'),
  R(HOUR, 'LEM300_CRM', 'co_cd', 'mov_no', 'mov_sq'), R(HOUR, 'SDC450_CRM', 'co_cd', 'h_cont_no', 'h_prime_no', 'd_equip_seq'),
  R(HOUR, 'SDC100_SUM_CRM', 'co_cd', 'cust_cd', 'cont_no', 'to_cont_no', 'fr_cont_no'),
];

/** A row's key as text: the key values in key order (a JSON array). */
export function rowKeyOf(row: Record<string, string | null>, key: string[]): string {
  const lower = new Map(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
  return JSON.stringify(key.map(k => {
    const v = lower.get(k.toLowerCase());
    if (v === null || v === undefined) throw new Error(`relay row without key column ${k}`);
    return v;
  }));
}
