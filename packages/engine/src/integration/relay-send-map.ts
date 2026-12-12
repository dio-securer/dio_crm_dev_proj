// F13b-5: the column map of the send (CRM -> relay request tables on 158). Pure: the CRM record values in, the relay rows
// out, or the list of relay columns that would be empty although the table needs them (then nothing is sent and the
// record says why). Codes are sent as stored: the fields read the common code table (crm_base_code), so the value is
// already the ERP code (BC505800, SD700100 ...). The draft and its questions are in the project files (f13b, send column map).
import type { RecordValue } from '../records/types';

/** A relay value: text, a number, a date or time (ISO text, the writer converts it by the column's type), or the relay clock. */
export type RelayValue = string | number | null | { now: true };
export interface SendRow { table: string; values: Record<string, RelayValue> }
export type Built = { ok: true; rows: SendRow[] } | { ok: false; missing: string[] };
type Values = Record<string, RecordValue | undefined>;

/** What every row of one request shares. `offsetMinutes` turns the CRM's UTC times into the ERP's local time (KST 540). */
export interface SendBase { coCd: string; uKey: string; empNo: string | null; offsetMinutes: number }
/** Settings of the send; entryCode is the order entry code (ent_bc), SD202960 "CRM order (new)" unless set otherwise. */
export interface SendSettings { entryCode: string }
export const DEFAULT_SEND_SETTINGS: SendSettings = { entryCode: 'SD202960' };
/** The flags of a new request row: sent by the CRM ('1'), no ERP result yet ('0'). */
export const SENT_FLAG = '1', NO_RESULT_FLAG = '0';

const NOW = { now: true } as const;
export const text = (v: RecordValue | undefined, max: number): string | null => {
  const t = v === null || v === undefined || typeof v === 'boolean' ? '' : String(v).trim();
  return t ? t.slice(0, max) : null;
};
const num = (v: RecordValue | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const yn = (v: RecordValue | undefined): string => (v === true ? 'Y' : 'N');
/** A date field (YYYY-MM-DD) as the start of that day. */
const day = (v: RecordValue | undefined): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(0, 10)}T00:00:00` : null);
/** A datetime field (UTC ISO) in the ERP's local time, without a zone. */
export function local(v: RecordValue | undefined, offsetMinutes: number): string | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t + offsetMinutes * 60000).toISOString().slice(0, 23) : null;
}

/** The request flags and the stamp every request table has. */
const flags = () => ({ sfdc_data: SENT_FLAG, erp_data: NO_RESULT_FLAG, itrg_cdt: NOW });

/** The rows, or the required columns left empty. */
function built(rows: SendRow[], required: Record<string, readonly string[]>): Built {
  const missing = new Set<string>();
  for (const r of rows) for (const c of required[r.table] ?? []) if (r.values[c] === null || r.values[c] === undefined || r.values[c] === '') missing.add(`${r.table}.${c}`);
  return missing.size ? { ok: false, missing: [...missing].sort() } : { ok: true, rows };
}

/** The NOT NULL columns of the request tables (158, 2026-12-10 structure check) that the CRM fills. */
export const REQUIRED: Record<string, readonly string[]> = {
  BCV100_CRM: ['co_cd', 'U_Key', 'hosp_nm', 'biz_no', 'ceo_nm', 'zip_cd', 'addr1', 'addr_prt', 'medical_care_no', 'open_dt', 'email', 'sal_kd', 'tel', 'sfdc_id'],
  SSF100_CRM: ['co_cd', 'U_Key', 'cont_cust_cd', 'cont_appr_req_date', 'cont_date', 'cont_kind_bc', 'cont_method_bc', 'cont_goods_nm',
    'cont_made_amt', 'cont_good_amt', 'cont_cond_amt', 'pkg_bc'],
  SDC130_CRM: ['co_cd', 'U_Key', 'U_Key_SSF100', 'setl_bc', 'install_mon', 'setl_line_seq', 'setl_amt', 'setl_date'],
  SDB100_CRM: ['co_cd', 'U_Key', 'U_Seq', 'so_dt', 'cust_cd', 'cont_no', 'so_bc', 'itm_cd', 'model_cd', 'so_qty', 'napum_type', 'emp_no'],
};

/** Account -> BCV100_CRM (IF-ERP-002). The row id (bigint) is given by the writer. address1/2 are ERP-filled (read-only on the
 * screens): a new account sends its full address as addr1 until the ERP has split it. */
export function accountRows(a: Values, b: SendBase): Built {
  return built([{ table: 'BCV100_CRM', values: {
    co_cd: b.coCd, U_Key: b.uKey, hosp_nm: text(a.hospital_name, 300) ?? text(a.name, 300), biz_no: text(a.business_no, 20),
    ceo_nm: text(a.rep_name, 50), zip_cd: text(a.postal_code, 20), addr1: text(a.address1, 400) ?? text(a.address, 400), addr2: text(a.address2, 400),
    addr_prt: text(a.address, 400), medical_care_no: text(a.institution_code, 50), open_dt: day(a.start_date),
    doctor_no: text(a.license_number, 500), email: text(a.tax_email, 100), sal_kd: text(a.dental_clinic_type, 20),
    tel: text(a.phone, 50), homepage: text(a.website, 100), sfdc_id: b.uKey, emp_no: text(a.erp_emp_no, 20) ?? b.empNo, ...flags(),
  } }], REQUIRED);
}

/** Contract -> SSF100_CRM (IF-ERP-004) and its payment plan lines -> SDC130_CRM (IF-ERP-011), sent together. */
export function contractRows(c: Values, account: Values, plans: Values[], b: SendBase): Built {
  const contract: SendRow = { table: 'SSF100_CRM', values: {
    co_cd: b.coCd, U_Key: b.uKey, cont_cust_cd: text(account.erp_code, 20),
    cont_appr_req_date: local(c.approval_requested_at, b.offsetMinutes) ?? NOW, cont_date: day(c.contract_date),
    cont_kind_bc: text(c.package_type, 20), cont_method_bc: text(c.package_detail, 20), cont_goods_nm: text(c.package_name, 255) ?? text(c.name, 255),
    cont_made_amt: num(c.product_amount) ?? 0, cont_good_amt: num(c.goods_amount) ?? 0, cont_cond_amt: num(c.amount),
    cust_cp: text(account.phone, 20), cust_email: text(account.tax_email, 100),
    cont_install_amt: num(c.surcharge_amount), cont_install_rate: num(c.surcharge_rate), cont_install_rate_dc: num(c.discount_rate),
    cont_install_rate_final: num(c.final_surcharge_rate), pkg_bc: text(c.package_division, 10), cury_bc: text(c.currency, 10),
    cont_rmks: text(c.special_terms, 2000), so_dept_rmks: text(c.head_office_terms, 2000),
    new_yn: yn(c.new_contract), re_yn: yn(c.renewal), close_yn: yn(c.closed), sfdc_id: b.uKey, ...flags(),
  } };
  const lines = [...plans].sort((x, y) => (num(x.line_no) ?? 0) - (num(y.line_no) ?? 0)).map((p, i): SendRow => ({ table: 'SDC130_CRM', values: {
    co_cd: b.coCd, U_Key: planKey(b.uKey, num(p.line_no) ?? i + 1), U_Key_SSF100: b.uKey, setl_bc: text(p.method, 10),
    install_mon: num(p.installments) ?? 1, setl_line_seq: num(p.line_no) ?? i + 1, setl_amt: num(p.first_amount), setl_date: day(p.first_date),
    sf_due_date: day(p.due_date), ...flags(),
  } }));
  return built([contract, ...lines], REQUIRED);
}
/** The key of one payment plan line: the contract's key and the line number. */
export const planKey = (contractKey: string, lineNo: number) => `${contractKey}-P${lineNo}`;

/** An order line and the product it orders. */
export interface OrderLine { item: Values; product: Values | undefined }
/** Order -> SDB100_CRM (IF-ERP-007): one relay row an order line, the order's key and the line number. */
export function orderRows(o: Values, lines: OrderLine[], contract: Values | undefined, account: Values | undefined, b: SendBase, s: SendSettings): Built {
  if (!lines.length) return { ok: false, missing: ['SDB100_CRM.U_Seq'] };
  const rows = [...lines].sort((x, y) => (num(x.item.line_no) ?? 0) - (num(y.item.line_no) ?? 0)).map((l, i): SendRow => ({ table: 'SDB100_CRM', values: {
    co_cd: b.coCd, U_Key: b.uKey, U_Seq: num(l.item.line_no) ?? i + 1, so_dt: day(o.order_date), cust_cd: text(account?.erp_code, 20),
    cont_no: text(contract?.erp_contract_no, 20), so_bc: text(o.order_type, 10), itm_cd: text(l.product?.item_code, 20),
    model_cd: text(l.product?.model, 40), so_qty: num(l.item.quantity), napum_type: text(o.delivery_type, 10),
    n_addr: text(o.ship_address, 300), n_zip_cd: text(o.ship_zip, 20), n_phone_no: text(o.ship_phone, 50), n_cust_nm2: text(o.ship_name, 100),
    quick_yn: yn(o.quick), rmks: text(o.remarks, 254), ent_bc: s.entryCode, cdt: NOW, emp_no: b.empNo, ...flags(),
  } }));
  return built(rows, REQUIRED);
}

/** NOT NULL number columns the CRM does not fill: the writer numbers them (max + 1) unless the table numbers them itself. */
export const NEXT_NUMBER: Record<string, string> = { BCV100_CRM: 'id' };
