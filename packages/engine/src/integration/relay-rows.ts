// F13b-3: the receive interfaces (ERP -> CRM) the worker reads, and the key of a relay row. The keys are the primary keys
// seen on the relay DB (2026-12-10 structure check). Tables without a stamp column or a key (SDC100_DTL_CRM, LEB120_CRM)
// are left for the full pass of a later step.

/**
 * The schedule of the relay task list (dio, 2026-12-10): everyMin minutes, or once a day at dailyAt (HH:MM, Korean time).
 * optional: a table the ERP has not made yet; the worker passes over it, without an error, while the relay DB lacks it.
 */
export interface ReceiveInterface { table: string; key: string[]; stamp: string; everyMin: number; dailyAt: string | null; optional?: boolean }

const DAY = 24 * 60, KST_OFFSET_MIN = 9 * 60, RETRY_MIN = 15;
const R = (when: number | string, table: string, ...key: string[]): ReceiveInterface =>
  ({ table, key, stamp: 'itrg_cdt', everyMin: typeof when === 'number' ? when : DAY, dailyAt: typeof when === 'string' ? when : null });

/** Minutes from now to the table's next run; a failed run is retried sooner. */
export function minutesUntilNext(i: ReceiveInterface, now: Date, failed: boolean): number {
  let next = i.everyMin;
  if (i.dailyAt) {
    const [h, m] = i.dailyAt.split(':').map(Number);
    const local = Math.floor(now.getTime() / 60000 + KST_OFFSET_MIN) % DAY;
    next = (h * 60 + m - local + DAY) % DAY || DAY;
  }
  return failed ? Math.min(next, RETRY_MIN) : next;
}
export const RECEIVE_INTERFACES: readonly ReceiveInterface[] = [
  R('07:00', 'DMA100_CRM', 'itm_cd'), R('06:57', 'DMG150_CRM', 'co_cd', 'sub_cd'), R('06:58', 'DMG900_CRM', 'co_cd', 'parent_itm', 'child_itm'),
  R(60, 'SDE100_CRM', 'co_cd', 'cont_no', 'col_no'), R(60, 'SDD100_CRM', 'co_cd', 'cont_no', 'sal_no'), R(65, 'SDB150_CRM', 'co_cd', 'so_no', 'so_sq'),
  R(62, 'LEM300_CRM', 'co_cd', 'mov_no', 'mov_sq'), R(60, 'SDC450_CRM', 'co_cd', 'h_cont_no', 'h_prime_no', 'd_equip_seq'),
  R(60, 'SDC100_SUM_CRM', 'co_cd', 'cust_cd', 'cont_no', 'to_cont_no', 'fr_cont_no'),
  // Found on 158 under _CRM names (dio, 2026-12-10), not the _IF names of the documents.
  R(60, 'BCV300_CRM', 'co_cd', 'cust_cd', 'seq', 'fr_dt'), R(60, 'SDC991_CRM', 'co_cd', 'cont_kind_bc', 'cont_method_bc'),
  // REQ-7: the sales owner of each district (HIRA district code), for the HIRA prospects. A working name: the ERP makes it.
  { ...R('07:00', 'SDA910_CRM', 'co_cd', 'sggu_cd', 'emp_no', 'fr_dt'), optional: true },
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
