// Queue an approved direct work for the ERP (IF-ERP-012), moved out of activity.service.ts (F13-2).
// A company without the ERP (erp_integration off) ends at the approval: the row is marked NOT_APPLICABLE and nothing is queued.
import crypto from 'node:crypto';
import type { DbQuery } from '../../database/database.service';
import { ERP_INTEGRATION, FeatureSource, companyFeatureOn } from './company-features';

export async function queueDirectWorkErp(source: FeatureSource | undefined, query: DbQuery, companyId: number, directWorkId: number): Promise<void> {
  const r = await query<any>(`SELECT d.*,a.status activity_status,CONVERT(varchar(36),a.public_id) activity_public_id
    FROM crm_direct_work d JOIN crm_activity a ON a.activity_id=d.activity_id WHERE d.direct_work_id=@directWorkId`, { directWorkId });
  const dw = r.recordset[0];
  if (!dw || dw.status !== 'DIVISION_APPROVED' || dw.activity_status !== 'COMPLETED' || dw.erp_sync_status !== 'NOT_REQUESTED') return;
  // F13-2: a company without the ERP (erp_integration off) ends at the approval; nothing is queued for the ERP.
  if (!(await companyFeatureOn(source, query, companyId, ERP_INTEGRATION))) {
    await query(`UPDATE crm_direct_work SET erp_sync_status='NOT_APPLICABLE',updated_at=SYSUTCDATETIME() WHERE direct_work_id=@directWorkId`, { directWorkId });
    return;
  }
  const requestId = crypto.randomUUID();
  const payload = { directWorkPublicId: String(dw.public_id), activityPublicId: dw.activity_public_id, workType: dw.work_type, reason: dw.reason };
  await query(`UPDATE crm_direct_work SET erp_sync_status='REQUESTING',erp_request_id=@requestId,updated_at=SYSUTCDATETIME() WHERE direct_work_id=@directWorkId`,
    { requestId, directWorkId });
  await query(`INSERT INTO crm_interface_log(company_id,request_id,interface_code,direction,entity_type,entity_id,request_json,status,retry_count,requested_at)
    VALUES(@companyId,@requestId,'IF-ERP-012','OUT','DIRECT_WORK',CONVERT(varchar(100),@directWorkId),@payload,'REQUESTING',0,SYSUTCDATETIME())`,
    { companyId, requestId, directWorkId, payload: JSON.stringify(payload) });
}
