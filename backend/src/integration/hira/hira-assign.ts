// REQ-7: who gets a new HIRA lead. The ERP keeps the sales owner of each district (HIRA district code) in its own table,
// sent to the relay DB as SDA910_CRM (a working name until the ERP names it) and copied by the ERP worker into crm_erp_row.
// Pure: the caller passes the copied rows, the CRM users by ERP employee number and how many HIRA leads each one holds.
//   one owner of the district -> that owner; several -> the main owner (main_yn = Y), else the one holding the fewest
//   HIRA leads (ties by employee number); none, or none who is an active CRM user -> unassigned.

export const AREA_OWNER_TABLE = 'SDA910_CRM';

export interface AreaOwnerRow { company: string; district: string; empNo: string; main: boolean; from: string | null; to: string | null; deleted: boolean }
export type Assignment =
  | { kind: 'OWNER'; owner: string; empNo: string }
  | { kind: 'UNASSIGNED'; reason: 'NO_AREA_OWNER' | 'NO_CRM_USER' };

const field = (data: Record<string, string | null>, name: string): string | null => {
  const k = Object.keys(data).find(x => x.toLowerCase() === name);
  const v = k === undefined ? null : data[k];
  return v === null || v === undefined || !String(v).trim() ? null : String(v).trim();
};
/** YYYYMMDD or YYYY-MM-DD (with or without a time) as YYYYMMDD. */
const day = (v: string | null): string | null => {
  if (!v) return null;
  const d = v.replace(/-/g, '').slice(0, 8);
  return /^\d{8}$/.test(d) ? d : null;
};

/** A copied relay row of the area owner table; null without a district or an employee number. flag 'D' = deleted in the ERP. */
export function areaOwnerRowOf(data: Record<string, string | null>, flag: string | null, gone: boolean): AreaOwnerRow | null {
  const district = field(data, 'sggu_cd'), empNo = field(data, 'emp_no');
  if (!district || !empNo) return null;
  return { company: field(data, 'co_cd') ?? '', district, empNo, main: (field(data, 'main_yn') ?? '').toUpperCase() === 'Y',
    from: day(field(data, 'fr_dt')), to: day(field(data, 'to_dt')), deleted: gone || (flag ?? '').toUpperCase() === 'D' };
}

/** The rows in force on `today` (YYYYMMDD) for the ERP company code. */
export function rowsInForce(rows: readonly AreaOwnerRow[], erpCompany: string, today: string): AreaOwnerRow[] {
  return rows.filter(r => !r.deleted && r.company === erpCompany && (!r.from || r.from <= today) && (!r.to || r.to >= today));
}

/** The owners a lead of the district may go to: the main owners when there are any, else all who are CRM users. */
function candidates(district: string | null, inForce: readonly AreaOwnerRow[], usersByEmp: ReadonlyMap<string, string>) {
  const rows = district ? inForce.filter(r => r.district === district) : [];
  const users = rows.flatMap(r => { const owner = usersByEmp.get(r.empNo); return owner ? [{ ...r, owner }] : []; });
  const mains = users.filter(u => u.main);
  return { rows, pool: mains.length ? mains : users };
}

export function assignOwner(district: string | null, inForce: readonly AreaOwnerRow[], usersByEmp: ReadonlyMap<string, string>,
  load: ReadonlyMap<string, number>): Assignment {
  const { rows, pool } = candidates(district, inForce, usersByEmp);
  if (!rows.length) return { kind: 'UNASSIGNED', reason: 'NO_AREA_OWNER' };
  if (!pool.length) return { kind: 'UNASSIGNED', reason: 'NO_CRM_USER' };
  const best = [...pool].sort((a, b) => (load.get(a.owner) ?? 0) - (load.get(b.owner) ?? 0) || a.empNo.localeCompare(b.empNo))[0];
  return { kind: 'OWNER', owner: best.owner, empNo: best.empNo };
}

/** Whether `owner` is still one the district's leads may go to (then a lead the run gave them stays with them). */
export function stillOwner(district: string | null, inForce: readonly AreaOwnerRow[], usersByEmp: ReadonlyMap<string, string>, owner: string | null): boolean {
  return !!owner && candidates(district, inForce, usersByEmp).pool.some(u => u.owner === owner);
}

/** Today in Korean time as YYYYMMDD. */
export function koreanDay(now: Date): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
}
