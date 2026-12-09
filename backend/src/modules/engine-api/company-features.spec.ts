// F13-2: a feature per company (by code) and the direct work ERP send that follows erp_integration.
import { ActivityService } from '../activity/activity.service';
import { companyFeatureOn, ERP_INTEGRATION } from './company-features';

const codes: Record<number, string> = { 1: 'DIO', 7: 'PT' };
function fakeDb(dw?: Record<string, unknown>) {
  const log: string[] = [];
  const query = async (text: string, params: Record<string, unknown> = {}) => {
    log.push(text.trim().split(/\s+/).slice(0, 2).join(' '));
    if (text.includes('FROM crm_company')) return { recordset: codes[params.companyId as number] ? [{ company_code: codes[params.companyId as number] }] : [] };
    if (text.includes('FROM crm_direct_work d')) return { recordset: dw ? [dw] : [] };
    return { recordset: [] };
  };
  return { query: query as any, log };
}
const source = (items: { key: string; enabled: boolean; companyCodes?: string[] }[]) => ({ model: async () => ({ bundle: { features: { items } } }) });
const ERP_HQ = source([{ key: ERP_INTEGRATION, enabled: true, companyCodes: ['DIO'] }]);

describe('company features (F13-2)', () => {
  it('a feature limited to companies is on only for those codes; an unnamed feature or no source keeps the old behaviour (on)', async () => {
    const { query } = fakeDb();
    expect(await companyFeatureOn(ERP_HQ, query, 1, ERP_INTEGRATION)).toBe(true);
    expect(await companyFeatureOn(ERP_HQ, query, 7, ERP_INTEGRATION)).toBe(false);
    expect(await companyFeatureOn(ERP_HQ, query, 99, ERP_INTEGRATION)).toBe(false);
    expect(await companyFeatureOn(source([]), query, 7, ERP_INTEGRATION)).toBe(true);
    expect(await companyFeatureOn(undefined, query, 7, ERP_INTEGRATION)).toBe(true);
    expect(await companyFeatureOn(source([{ key: ERP_INTEGRATION, enabled: false }]), query, 1, ERP_INTEGRATION)).toBe(false);
  });

  const ready = { direct_work_id: 5, public_id: 'p', status: 'DIVISION_APPROVED', activity_status: 'COMPLETED', erp_sync_status: 'NOT_REQUESTED', work_type: 'DIRECT_OUT', reason: 'r' };
  const run = async (companyId: number) => {
    const db = fakeDb(ready);
    const svc = new ActivityService({} as any, { records: ERP_HQ } as any);
    await (svc as any).queueDirectWorkErpIfReady(db.query, companyId, 5);
    return db.log;
  };

  it('direct work in the head office (ERP on) is queued for the ERP as before', async () => {
    const log = await run(1);
    expect(log).toContain('INSERT INTO');
    expect(log.filter(l => l === 'UPDATE crm_direct_work')).toHaveLength(1);
  });

  it('direct work in a company without the ERP ends at the approval: NOT_APPLICABLE, nothing queued', async () => {
    const db = fakeDb(ready);
    const svc = new ActivityService({} as any, { records: ERP_HQ } as any);
    const texts: string[] = [];
    await (svc as any).queueDirectWorkErpIfReady(async (t: string, p: any) => { texts.push(t); return db.query(t, p); }, 7, 5);
    expect(texts.some(t => t.includes("erp_sync_status='NOT_APPLICABLE'"))).toBe(true);
    expect(texts.some(t => t.includes('crm_interface_log'))).toBe(false);
  });

  it('without the engine (older wiring) direct work is queued as before', async () => {
    const db = fakeDb(ready);
    await (new ActivityService({} as any) as any).queueDirectWorkErpIfReady(db.query, 7, 5);
    expect(db.log).toContain('INSERT INTO');
  });
});
