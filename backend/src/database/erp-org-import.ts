// F3-1: the organisation feed an ERP sends (units with their head, and the people in them), checked and written into
// crm_organization, crm_user and crm_org_head. crm_organization has no head column, so the heads live in their own
// table, filled only by this import: what the ERP says stays in one place and the existing screens are untouched.
// The import is idempotent (MERGE on the company and the ERP code) and only narrows what it no longer receives
// (units and people of the same company that came from the ERP and are missing are made inactive, never deleted).
// It never creates a company: the company must exist. Until the real ERP is connected, the feed for the synthetic
// company -1 is built from metadata/security/org by scripts/meta-db/seed-virtual-erp-org.mjs.
import type { MetaQuery, MetaTransactional } from './crm-meta-version-store';

export interface ErpUnit { erpOrgCode: string; parentErpOrgCode?: string; name: string; type: string; headErpUserCode?: string }
export interface ErpPerson { erpUserCode: string; name: string; erpOrgCode: string; loginId: string }
export interface ErpOrgFeed { companyId: number; units: ErpUnit[]; people: ErpPerson[] }
export interface ErpFeedIssue { code: string; at: string }
export interface ErpImportResult { units: number; people: number; heads: number; deactivatedUnits: number; deactivatedPeople: number }

const SAFE = /^[A-Za-z0-9._-]{1,50}$/;
const textOk = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** Problems of a feed; an empty list means it can be imported. Nothing is written for a feed with problems. */
export function checkErpOrgFeed(feed: ErpOrgFeed): ErpFeedIssue[] {
  const issues: ErpFeedIssue[] = [];
  const add = (code: string, at: string) => issues.push({ code, at });
  if (!Number.isSafeInteger(feed?.companyId)) add('BAD_COMPANY', 'companyId');
  const units = Array.isArray(feed?.units) ? feed.units : [], people = Array.isArray(feed?.people) ? feed.people : [];
  if (!units.length) add('NO_UNITS', 'units');
  const codes = new Map<string, ErpUnit>(), users = new Map<string, ErpPerson>(), logins = new Set<string>();
  units.forEach((u, i) => {
    if (!SAFE.test(u?.erpOrgCode ?? '')) return add('BAD_CODE', `units/${i}/erpOrgCode`);
    if (codes.has(u.erpOrgCode)) add('DUPLICATE_UNIT', `units/${i}`);
    codes.set(u.erpOrgCode, u);
    if (!textOk(u.name, 100)) add('BAD_NAME', `units/${i}/name`);
    if (!textOk(u.type, 30)) add('BAD_TYPE', `units/${i}/type`);
  });
  people.forEach((p, i) => {
    if (!SAFE.test(p?.erpUserCode ?? '')) return add('BAD_CODE', `people/${i}/erpUserCode`);
    if (users.has(p.erpUserCode)) add('DUPLICATE_PERSON', `people/${i}`);
    users.set(p.erpUserCode, p);
    if (!SAFE.test(p.loginId ?? '') || logins.has(p.loginId)) add('BAD_LOGIN', `people/${i}/loginId`);
    logins.add(p.loginId);
    if (!textOk(p.name, 100)) add('BAD_NAME', `people/${i}/name`);
    if (!codes.has(p.erpOrgCode)) add('UNKNOWN_UNIT', `people/${i}/erpOrgCode`);
  });
  units.forEach((u, i) => {
    if (u.parentErpOrgCode !== undefined && !codes.has(u.parentErpOrgCode)) add('UNKNOWN_PARENT', `units/${i}/parentErpOrgCode`);
    if (u.headErpUserCode !== undefined && !users.has(u.headErpUserCode)) add('UNKNOWN_HEAD', `units/${i}/headErpUserCode`);
  });
  for (const u of units) {
    const seen = new Set<string>();
    for (let at: ErpUnit | undefined = u; at?.parentErpOrgCode !== undefined; at = codes.get(at.parentErpOrgCode)) {
      if (seen.has(at.erpOrgCode)) { add('CYCLE', `units/${u.erpOrgCode}`); break; }
      seen.add(at.erpOrgCode);
    }
  }
  return issues;
}

export class ErpFeedError extends Error {
  constructor(readonly issues: ErpFeedIssue[]) { super(`ERP_FEED_INVALID ${issues.map(i => `${i.code}@${i.at}`).join(', ')}`); }
}

/** Parents before children, so each unit's parent row exists when the unit is written. */
function parentsFirst(units: ErpUnit[]): ErpUnit[] {
  const byCode = new Map(units.map(u => [u.erpOrgCode, u])), done = new Set<string>(), out: ErpUnit[] = [];
  const visit = (u: ErpUnit) => {
    if (done.has(u.erpOrgCode)) return;
    if (u.parentErpOrgCode !== undefined) visit(byCode.get(u.parentErpOrgCode)!);
    done.add(u.erpOrgCode); out.push(u);
  };
  units.forEach(visit);
  return out;
}

export const CRM_ORG_HEAD_SCHEMA = `IF OBJECT_ID(N'dbo.crm_org_head', N'U') IS NULL
CREATE TABLE dbo.crm_org_head (
  organization_id bigint NOT NULL PRIMARY KEY,
  company_id bigint NOT NULL,
  head_user_id bigint NOT NULL,
  imported_at datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_org_head_org FOREIGN KEY(organization_id) REFERENCES dbo.crm_organization(organization_id),
  CONSTRAINT FK_org_head_user FOREIGN KEY(head_user_id) REFERENCES dbo.crm_user(user_id)
)`;

const UNIT_MERGE = `MERGE dbo.crm_organization WITH (HOLDLOCK) AS t
USING (SELECT @company AS company_id, @code AS organization_code) AS s
ON t.company_id = s.company_id AND t.organization_code = s.organization_code
WHEN MATCHED THEN UPDATE SET organization_name = @name, organization_type = @type, erp_org_code = @code,
  parent_organization_id = (SELECT p.organization_id FROM dbo.crm_organization p WHERE p.company_id = @company AND p.organization_code = @parent),
  is_active = 1, deleted_yn = 0, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (company_id, organization_code, organization_name, organization_type, erp_org_code, parent_organization_id)
  VALUES (@company, @code, @name, @type, @code,
  (SELECT p.organization_id FROM dbo.crm_organization p WHERE p.company_id = @company AND p.organization_code = @parent));`;

// People from the ERP cannot log in with a password: the hash is not a hash any login accepts.
const PERSON_MERGE = `MERGE dbo.crm_user WITH (HOLDLOCK) AS t
USING (SELECT @company AS company_id, @login AS login_id) AS s
ON t.company_id = s.company_id AND t.login_id = s.login_id
WHEN MATCHED THEN UPDATE SET user_name = @name, erp_user_code = @erp, is_active = 1, deleted_yn = 0, updated_at = SYSUTCDATETIME(),
  organization_id = (SELECT o.organization_id FROM dbo.crm_organization o WHERE o.company_id = @company AND o.organization_code = @org)
WHEN NOT MATCHED THEN INSERT (company_id, login_id, user_name, password_hash, erp_user_code, organization_id)
  VALUES (@company, @login, @name, '!ERP-NO-LOGIN', @erp,
  (SELECT o.organization_id FROM dbo.crm_organization o WHERE o.company_id = @company AND o.organization_code = @org));`;

const DEACTIVATE_UNITS = `UPDATE dbo.crm_organization SET is_active = 0, updated_at = SYSUTCDATETIME()
WHERE company_id = @company AND erp_org_code IS NOT NULL AND is_active = 1
  AND organization_code NOT IN (SELECT value FROM OPENJSON(@codes));
SELECT @@ROWCOUNT AS n;`;
const DEACTIVATE_PEOPLE = `UPDATE dbo.crm_user SET is_active = 0, updated_at = SYSUTCDATETIME()
WHERE company_id = @company AND erp_user_code IS NOT NULL AND is_active = 1
  AND erp_user_code NOT IN (SELECT value FROM OPENJSON(@codes));
SELECT @@ROWCOUNT AS n;`;
const HEADS_CLEAR = 'DELETE FROM dbo.crm_org_head WHERE company_id = @company;';
const HEAD_INSERT = `INSERT INTO dbo.crm_org_head (organization_id, company_id, head_user_id)
SELECT o.organization_id, @company, u.user_id FROM dbo.crm_organization o
JOIN dbo.crm_user u ON u.company_id = @company AND u.erp_user_code = @head AND u.is_active = 1 AND u.deleted_yn = 0
WHERE o.company_id = @company AND o.organization_code = @code;`;

const count = (r: { recordset: Record<string, unknown>[] }) => Number(r.recordset?.[0]?.n ?? 0);

async function write(query: MetaQuery, feed: ErpOrgFeed): Promise<ErpImportResult> {
  const company = feed.companyId;
  const exists = await query('SELECT company_id FROM dbo.crm_company WHERE company_id = @company;', { company });
  if (!exists.recordset.length) throw new ErpFeedError([{ code: 'UNKNOWN_COMPANY', at: 'companyId' }]);
  await query(CRM_ORG_HEAD_SCHEMA);
  for (const u of parentsFirst(feed.units)) {
    await query(UNIT_MERGE, { company, code: u.erpOrgCode, name: u.name, type: u.type, parent: u.parentErpOrgCode ?? null });
  }
  for (const p of feed.people) {
    await query(PERSON_MERGE, { company, login: p.loginId, name: p.name, erp: p.erpUserCode, org: p.erpOrgCode });
  }
  const deactivatedUnits = count(await query(DEACTIVATE_UNITS, { company, codes: JSON.stringify(feed.units.map(u => u.erpOrgCode)) }));
  const deactivatedPeople = count(await query(DEACTIVATE_PEOPLE, { company, codes: JSON.stringify(feed.people.map(p => p.erpUserCode)) }));
  await query(HEADS_CLEAR, { company });
  const heads = feed.units.filter(u => u.headErpUserCode !== undefined);
  for (const u of heads) await query(HEAD_INSERT, { company, code: u.erpOrgCode, head: u.headErpUserCode });
  return { units: feed.units.length, people: feed.people.length, heads: heads.length, deactivatedUnits, deactivatedPeople };
}

/** Checks the feed, then writes it in one transaction (all or nothing). */
export async function importErpOrgFeed(db: MetaTransactional, feed: ErpOrgFeed): Promise<ErpImportResult> {
  const issues = checkErpOrgFeed(feed);
  if (issues.length) throw new ErpFeedError(issues);
  return db.transaction(query => write(query, feed));
}

/** The rows orgChartFromRows needs, as the engine API will read them (F3-2). */
export const ORG_ROWS_SQL = {
  orgs: `SELECT organization_id, parent_organization_id, erp_org_code, is_active FROM dbo.crm_organization
WHERE company_id = @company AND deleted_yn = 0;`,
  users: `SELECT CONVERT(varchar(36), public_id) AS public_id, organization_id, erp_user_code, is_active FROM dbo.crm_user
WHERE company_id = @company AND deleted_yn = 0;`,
  heads: `SELECT h.organization_id, CONVERT(varchar(36), u.public_id) AS head_public_id FROM dbo.crm_org_head h
JOIN dbo.crm_user u ON u.user_id = h.head_user_id AND u.is_active = 1
WHERE h.company_id = @company;`,
} as const;
