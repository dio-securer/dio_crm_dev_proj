// F3-2: approved snapshots of a company's org chart from the ERP import (crm_organization, crm_user, crm_org_head).
// The engine uses only the last APPROVED snapshot. After an import, a new snapshot is taken and compared with the last
// approved one (engine chartWidenings, the same question as D07): if nobody sees more people it is APPROVED at once,
// otherwise it is PENDING until an admin with the platform publish permission approves it. A widening chart change
// therefore never reaches row access unreviewed (fails closed). Rows of the ERP tables are read, never written, here.
import { chartWidenings, type ChartWidening, type OrgChart } from '@dio-crm/engine';
import { orgChartFromRows } from '../modules/engine-api/org-chart';
import type { MetaQuery, MetaTransactional } from './crm-meta-version-store';
import { ORG_ROWS_SQL } from './erp-org-import';

export type SnapshotStatus = 'APPROVED' | 'PENDING' | 'SUPERSEDED';
export interface OrgChartSnapshot { id: number; companyId: number; status: SnapshotStatus; widenings: ChartWidening[]; takenBy: string; approvedBy?: string }
export class SnapshotError extends Error { constructor(readonly code: 'NOT_FOUND' | 'BAD_STATE' | 'NOT_LATEST') { super(code); } }

export const CRM_ORG_SNAPSHOT_SCHEMA = `IF OBJECT_ID(N'dbo.crm_org_chart_snapshot', N'U') IS NULL
CREATE TABLE dbo.crm_org_chart_snapshot (
  snapshot_id bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
  company_id bigint NOT NULL,
  status varchar(12) NOT NULL,
  chart_json nvarchar(max) NOT NULL,
  widenings_json nvarchar(max) NOT NULL,
  taken_by nvarchar(100) NOT NULL,
  taken_at datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
  approved_by nvarchar(100) NULL,
  approved_at datetime2(0) NULL
)`;

const LOCK = `DECLARE @r INT; EXEC @r = sp_getapplock @Resource = N'crm_org_chart_snapshot', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
IF @r < 0 THROW 51010, 'org chart snapshot lock not granted', 1;`;
const LAST_APPROVED = `SELECT TOP 1 snapshot_id, chart_json FROM dbo.crm_org_chart_snapshot
WHERE company_id = @company AND status = 'APPROVED' ORDER BY snapshot_id DESC;`;

type Row = Record<string, unknown>;
/** The company's chart as the ERP tables hold it now. */
export async function chartFromTables(query: MetaQuery, company: number): Promise<OrgChart> {
  const orgs = (await query(ORG_ROWS_SQL.orgs, { company })).recordset as Row[];
  const users = (await query(ORG_ROWS_SQL.users, { company })).recordset as Row[];
  const heads: Record<string, string> = {};
  for (const h of (await query(ORG_ROWS_SQL.heads, { company })).recordset as Row[]) heads[String(h.organization_id)] = String(h.head_public_id).toUpperCase();
  return orgChartFromRows(
    orgs.map(o => ({ organization_id: Number(o.organization_id), parent_organization_id: o.parent_organization_id === null ? null : Number(o.parent_organization_id), erp_org_code: (o.erp_org_code as string | null) ?? null, is_active: o.is_active as boolean })),
    users.map(u => ({ public_id: String(u.public_id).toUpperCase(), organization_id: u.organization_id === null ? null : Number(u.organization_id), erp_user_code: (u.erp_user_code as string | null) ?? null, is_active: u.is_active as boolean })),
    heads,
  );
}

const snapshotOf = (r: Row): OrgChartSnapshot => ({
  id: Number(r.snapshot_id), companyId: Number(r.company_id), status: r.status as SnapshotStatus,
  widenings: JSON.parse(String(r.widenings_json)), takenBy: String(r.taken_by), ...(r.approved_by ? { approvedBy: String(r.approved_by) } : {}),
});

export class OrgChartSnapshots {
  constructor(private readonly db: MetaTransactional) {}

  /** Takes a snapshot of the company's chart now; APPROVED when it widens nobody, PENDING otherwise. Earlier PENDING ones are SUPERSEDED. */
  take(company: number, by: string): Promise<OrgChartSnapshot> {
    return this.db.transaction(async query => {
      await query(CRM_ORG_SNAPSHOT_SCHEMA);
      await query(LOCK);
      const chart = await chartFromTables(query, company);
      const last = (await query(LAST_APPROVED, { company })).recordset[0] as Row | undefined;
      const widenings = chartWidenings(last ? JSON.parse(String(last.chart_json)) : undefined, chart);
      const status: SnapshotStatus = widenings.length ? 'PENDING' : 'APPROVED';
      await query(`UPDATE dbo.crm_org_chart_snapshot SET status = 'SUPERSEDED' WHERE company_id = @company AND status = 'PENDING';`, { company });
      const r = await query(`INSERT INTO dbo.crm_org_chart_snapshot (company_id, status, chart_json, widenings_json, taken_by${status === 'APPROVED' ? ', approved_by, approved_at' : ''})
OUTPUT INSERTED.snapshot_id, INSERTED.company_id, INSERTED.status, INSERTED.widenings_json, INSERTED.taken_by, INSERTED.approved_by
VALUES (@company, @status, @chart, @widenings, @by${status === 'APPROVED' ? ", N'auto: no widening', SYSUTCDATETIME()" : ''});`,
      { company, status, chart: JSON.stringify(chart), widenings: JSON.stringify(widenings), by });
      return snapshotOf(r.recordset[0] as Row);
    });
  }

  /** Approves a PENDING snapshot; only the newest snapshot of its company can be approved. The caller checks the permission. */
  approve(id: number, by: string): Promise<OrgChartSnapshot> {
    return this.db.transaction(async query => {
      await query(CRM_ORG_SNAPSHOT_SCHEMA);
      await query(LOCK);
      const row = (await query('SELECT snapshot_id, company_id, status FROM dbo.crm_org_chart_snapshot WHERE snapshot_id = @id;', { id })).recordset[0] as Row | undefined;
      if (!row) throw new SnapshotError('NOT_FOUND');
      if (row.status !== 'PENDING') throw new SnapshotError('BAD_STATE');
      const newest = (await query('SELECT MAX(snapshot_id) AS id FROM dbo.crm_org_chart_snapshot WHERE company_id = @company;', { company: row.company_id })).recordset[0] as Row;
      if (Number(newest.id) !== id) throw new SnapshotError('NOT_LATEST');
      const r = await query(`UPDATE dbo.crm_org_chart_snapshot SET status = 'APPROVED', approved_by = @by, approved_at = SYSUTCDATETIME()
OUTPUT INSERTED.snapshot_id, INSERTED.company_id, INSERTED.status, INSERTED.widenings_json, INSERTED.taken_by, INSERTED.approved_by
WHERE snapshot_id = @id AND status = 'PENDING';`, { id, by });
      return snapshotOf(r.recordset[0] as Row);
    });
  }

  /** The company's last approved chart, or undefined (then the engine falls back to the metadata chart). */
  approved(company: number): Promise<OrgChart | undefined> {
    return this.db.transaction(async query => {
      const exists = (await query(`SELECT OBJECT_ID(N'dbo.crm_org_chart_snapshot', N'U') AS t;`)).recordset[0] as Row | undefined;
      if (!exists || exists.t === null || exists.t === undefined) return undefined;
      const last = (await query(LAST_APPROVED, { company })).recordset[0] as Row | undefined;
      return last ? (JSON.parse(String(last.chart_json)) as OrgChart) : undefined;
    });
  }

  pending(company: number): Promise<OrgChartSnapshot[]> {
    return this.db.transaction(async query => {
      await query(CRM_ORG_SNAPSHOT_SCHEMA);
      const r = await query(`SELECT snapshot_id, company_id, status, widenings_json, taken_by, approved_by FROM dbo.crm_org_chart_snapshot
WHERE company_id = @company AND status = 'PENDING' ORDER BY snapshot_id;`, { company });
      return (r.recordset as Row[]).map(snapshotOf);
    });
  }
}
