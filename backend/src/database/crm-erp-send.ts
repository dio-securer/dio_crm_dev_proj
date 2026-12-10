// F13b-5: the requests the CRM has queued for the ERP (crm_interface_log, status REQUESTING), counted by interface. Only
// the counts are read: the send preview needs no request content.
import type { MetaQuery } from './crm-meta-version-store';

export async function waitingRequests(query: MetaQuery): Promise<{ code: string; waiting: number }[]> {
  const res = await query(`SELECT interface_code AS code, COUNT(*) AS n FROM crm_interface_log WHERE status = @status
    GROUP BY interface_code ORDER BY interface_code`, { status: 'REQUESTING' });
  return res.recordset.map(r => ({ code: String(r.code), waiting: Number(r.n) }));
}
