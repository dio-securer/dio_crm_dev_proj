// F13b-6: the code values the send step writes to the relay request tables: the CRM code (metadata/codes) of a choice
// field -> the ERP code. Matched by name with the ERP code lists dio read on 2026-12-10 (BCA200V on 152, SDC991_CRM on
// 158). A CRM code with no ERP code is left out on purpose: the send step refuses such a record instead of guessing.

/** codeGroup (metadata/codes key) -> CRM code -> ERP code. */
export const SEND_CODE_MAPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  order_delivery_type: { V01: 'BC9121', V02: 'BC9122', V03: 'BC9123', V04: 'BC9124' },
  payment_schedule_method: { V01: 'BC527300', V02: 'BC527310', V03: 'BC527330', V04: 'BC527320', V05: 'BC527340', V06: 'BC527350',
    V07: 'BC527372', V08: 'BC527370' },
  contract_package_division: { V01: 'SD707100', V02: 'SD707300', V03: 'SD707200' },
  order_type: { V01: 'SD250100', V02: 'SD250101', V03: 'SD250102', V04: 'SD250120', V05: 'SD250150', V06: 'SD250160' },
  contract_package_type: { V01: 'SD700100', V02: 'SD700400', V03: 'SD700280', V04: 'SD700180', V05: 'SD700260', V06: 'SD700150',
    V07: 'SD700300', V08: 'SD700120', V09: 'SD700130', V10: 'SD700210', V11: 'SD700230', V12: 'SD700115', V13: 'SD700290',
    V14: 'SD700998', V16: 'SD700110', V17: 'SD700140', V18: 'SD700160', V19: 'SD700170', V20: 'SD700190', V21: 'SD700192',
    V22: 'SD700200', V23: 'SD700220', V24: 'SD700240', V25: 'SD700241', V26: 'SD700270' },
  contract_package_detail: { V01: 'SD702100', V02: 'SD702753', V03: 'SD702711', V04: 'SD702712', V05: 'SD702713', V06: 'SD702714',
    V07: 'SD702715', V08: 'SD702406', V09: 'SD702724', V10: 'SD702729', V11: 'SD702743', V12: 'SD702744', V13: 'SD702745',
    V14: 'SD702746', V15: 'SD702601', V16: 'SD702747', V17: 'SD702721', V18: 'SD702730', V19: 'SD702731', V20: 'SD702741',
    V21: 'SD702742', V22: 'SD702120' },
};
const CURRENCY_PREFIX = 'BC400';

/** The ERP code of a CRM choice, or null when there is none (the record is then not sent). */
export function erpCodeOf(codeGroup: string, crmCode: string | null | undefined): string | null {
  if (!crmCode) return null;
  if (codeGroup === 'contract_currency') return /^[A-Z]{3}$/.test(crmCode) ? CURRENCY_PREFIX + crmCode : null;
  return SEND_CODE_MAPS[codeGroup]?.[crmCode] ?? null;
}
