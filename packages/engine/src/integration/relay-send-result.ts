// F13b-5: which CRM records wait for the send, what a send or a refused send writes on them, and what the ERP's answer
// (the same relay row, erp_data '1') writes back. Pure. The answer's meaning is read from the column names: an ERP code
// (customer code, contract number, order number) means registered; an answer without it means refused. Not yet seen on
// real ERP answers: check it on the test relay DB before the switches go on.
import type { RecordValue } from '../records/types';

export type SendObject = 'account' | 'contract' | 'order';
export interface SendObjectDef {
  object: SendObject; code: string; table: string; keyPrefix: string;
  /** Field values a waiting record has (all of them). */
  waiting: Record<string, string>;
  /** Written when the rows are on 158. */
  sent: Record<string, RecordValue>;
  /** The field that tells the user why the send or the ERP refused. */
  errorField: string;
  /** Written with the reason when the send is refused (a required value is empty) or the ERP refuses. */
  refused: Record<string, RecordValue>;
}

export const SEND_OBJECTS: readonly SendObjectDef[] = [
  { object: 'account', code: 'IF-ERP-002', table: 'BCV100_CRM', keyPrefix: 'DIOCRM-AC', waiting: { integration_status: 'V01' },
    sent: { integration_status: 'V02', integration_fail_reason: null }, errorField: 'integration_fail_reason', refused: { integration_status: 'V03' } },
  { object: 'contract', code: 'IF-ERP-004', table: 'SSF100_CRM', keyPrefix: 'DIOCRM-CT', waiting: { status: 'REQUESTED', integration_status: 'V01' },
    sent: { integration_status: 'V02', integration_error: null }, errorField: 'integration_error',
    refused: { integration_status: 'V03', status: 'REJECTED', approval_office: 'V04', approval_sales: 'V04' } },
  { object: 'order', code: 'IF-ERP-007', table: 'SDB100_CRM', keyPrefix: 'DIOCRM-OR', waiting: { integration_status: 'V01' },
    sent: { integration_status: 'V02', integration_error: null }, errorField: 'integration_error', refused: { integration_status: 'V03' } },
];
export const sendObject = (object: string) => SEND_OBJECTS.find(d => d.object === object);

/** The relay key of one send of a record: prefix, record id, attempt (a refused record can be sent again under a new key). */
export const sendKey = (def: SendObjectDef, recordId: string, attempt: number) => `${def.keyPrefix}-${recordId}-${attempt}`;

/** The values a refused send writes: the reason is the list of relay columns left empty. */
export function refusedValues(def: SendObjectDef, reason: string): Record<string, RecordValue> {
  return { ...def.refused, [def.errorField]: reason.slice(0, 4000) };
}

/** One relay row as read back (every column as text). */
export type AnswerRow = Record<string, string | null>;
export interface Answer { ok: boolean; values: Record<string, RecordValue>; lines?: { seq: number; values: Record<string, RecordValue> }[] }

const t = (v: string | null | undefined) => { const s = (v ?? '').trim(); return s || null; };
const answered = (r: AnswerRow) => t(r.erp_data) === '1';
/** The status columns of a refused answer, as the reason (codes only, no row content). */
const why = (r: AnswerRow, cols: string[]) => `ERP_REFUSED ${cols.map(c => `${c}=${t(r[c]) ?? '-'}`).join(' ')}`;

/** The ERP's answer to an account request, or undefined while it has not answered. */
export function accountAnswer(r: AnswerRow): Answer | undefined {
  if (!answered(r)) return undefined;
  const code = t(r.cust_cd);
  return code
    ? { ok: true, values: { integration_status: 'V04', erp_code: code.slice(0, 20), erp_in_use: t(r.use_yn)?.toUpperCase() === 'Y', integration_fail_reason: null } }
    : { ok: false, values: refusedValues(SEND_OBJECTS[0], why(r, ['stat_bc', 'appr_bc', 'trade_bc'])) };
}

/** The ERP's answer to a contract request (approved with its contract number, or refused). */
export function contractAnswer(r: AnswerRow): Answer | undefined {
  if (!answered(r)) return undefined;
  const no = t(r.cont_no);
  return no
    ? { ok: true, values: { integration_status: 'V04', status: 'APPROVED', erp_contract_no: no.slice(0, 40), approval_office: 'V03', approval_sales: 'V03', integration_error: null } }
    : { ok: false, values: refusedValues(SEND_OBJECTS[1], why(r, ['stat_bc1', 'stat_bc2'])) };
}

/** The ERP's answer to an order (all its lines answered): the order number and each line's number. */
export function orderAnswer(rows: AnswerRow[]): Answer | undefined {
  if (!rows.length || !rows.every(answered)) return undefined;
  const no = t(rows.map(r => r.erp_so_no).find(v => t(v)) ?? null);
  if (!no) return { ok: false, values: refusedValues(SEND_OBJECTS[2], why(rows[0], ['stat_bc'])) };
  const lines = rows.map(r => ({ seq: Number(r.U_Seq), values: { erp_line_no: Number.isFinite(Number(t(r.erp_so_sq))) && t(r.erp_so_sq) ? Number(r.erp_so_sq) : null } as Record<string, RecordValue> }));
  return { ok: true, values: { integration_status: 'V04', erp_order_no: no.slice(0, 40), integration_error: null }, lines };
}

/** The columns read back from a request table for the answer. */
export const ANSWER_COLUMNS: Record<SendObject, readonly string[]> = {
  account: ['U_Key', 'erp_data', 'cust_cd', 'use_yn', 'stat_bc', 'appr_bc', 'trade_bc'],
  contract: ['U_Key', 'erp_data', 'cont_no', 'stat_bc1', 'stat_bc2'],
  order: ['U_Key', 'U_Seq', 'erp_data', 'erp_so_no', 'erp_so_sq', 'stat_bc'],
};
