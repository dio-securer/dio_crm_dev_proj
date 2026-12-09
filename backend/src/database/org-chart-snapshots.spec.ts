// F3-2 synthetic checks: snapshots of the ERP org chart are approved at once only when nobody sees more people,
// a widening one stays PENDING (the engine keeps the last approved chart), and only admins take and approve them.
import { HttpException } from '@nestjs/common';
import type { MetaQuery, MetaTransactional } from './crm-meta-version-store';
import { OrgChartSnapshots, SnapshotError } from './org-chart-snapshots';
import { OrgChartAdmin } from '../modules/engine-api/org-chart-admin.controller';

type Row = Record<string, any>;
/** ERP tables (orgs, users, heads) and the snapshot table in memory, answering exactly the statements used. */
function fake() {
  const t = {
    orgs: [{ organization_id: 1, parent_organization_id: null, erp_org_code: 'dom', is_active: true }, { organization_id: 2, parent_organization_id: 1, erp_org_code: 'br', is_active: true }] as Row[],
    users: [{ public_id: 'H-DOM', organization_id: 1, erp_user_code: 'h-dom', is_active: true }, { public_id: 'H-BR', organization_id: 2, erp_user_code: 'h-br', is_active: true }, { public_id: 'S-1', organization_id: 2, erp_user_code: 's-1', is_active: true }] as Row[],
    heads: [{ organization_id: 1, head_public_id: 'h-dom' }, { organization_id: 2, head_public_id: 'h-br' }] as Row[],
    snaps: [] as Row[], table: false,
  };
  const query: MetaQuery = async (text, p: Row = {}) => {
    if (text.startsWith('CREATE TABLE IF NOT EXISTS crm_org_chart_snapshot')) { t.table = true; return { recordset: [] }; }
    if (text.startsWith('SELECT pg_advisory_xact_lock(')) return { recordset: [] };
    if (text.startsWith("SELECT to_regclass('crm_org_chart_snapshot')")) return { recordset: [{ t: t.table ? 'crm_org_chart_snapshot' : null }] };
    if (text.startsWith('SELECT organization_id, parent_organization_id')) return { recordset: t.orgs };
    if (text.startsWith('SELECT public_id::text')) return { recordset: t.users };
    if (text.startsWith('SELECT h.organization_id')) return { recordset: t.heads };
    if (text.startsWith('SELECT snapshot_id, chart_json')) return { recordset: t.snaps.filter(s => s.company_id === p.company && s.status === 'APPROVED').slice(-1) };
    if (text.startsWith("UPDATE crm_org_chart_snapshot SET status = 'SUPERSEDED'")) { t.snaps.filter(s => s.company_id === p.company && s.status === 'PENDING').forEach(s => { s.status = 'SUPERSEDED'; }); return { recordset: [] }; }
    if (text.startsWith('INSERT INTO crm_org_chart_snapshot')) {
      const row = { snapshot_id: t.snaps.length + 1, company_id: p.company, status: p.status, chart_json: p.chart, widenings_json: p.widenings, taken_by: p.by, approved_by: p.status === 'APPROVED' ? 'auto: no widening' : null };
      t.snaps.push(row); return { recordset: [row] };
    }
    if (text.startsWith('SELECT snapshot_id, company_id, status FROM')) return { recordset: t.snaps.filter(s => s.snapshot_id === p.id) };
    if (text.startsWith('SELECT MAX(snapshot_id)')) return { recordset: [{ id: Math.max(0, ...t.snaps.filter(s => s.company_id === p.company).map(s => s.snapshot_id)) }] };
    if (text.startsWith("UPDATE crm_org_chart_snapshot SET status = 'APPROVED'")) {
      const s = t.snaps.find(x => x.snapshot_id === p.id && x.status === 'PENDING')!; s.status = 'APPROVED'; s.approved_by = p.by; return { recordset: [s] };
    }
    if (text.startsWith('SELECT snapshot_id, company_id, status, widenings_json')) return { recordset: t.snaps.filter(s => s.company_id === p.company && s.status === 'PENDING') };
    throw new Error(`unexpected SQL: ${text.slice(0, 60)}`);
  };
  const db: MetaTransactional = { transaction: work => work(query) };
  return { t, snaps: new OrgChartSnapshots(db) };
}

describe('org chart snapshots (F3-2)', () => {
  it('has no approved chart before any snapshot (the engine then uses the metadata chart)', async () => {
    expect(await fake().snaps.approved(-1)).toBeUndefined();
  });

  it('holds the first chart as PENDING (every head gains people) and uses it only after approval', async () => {
    const { snaps } = fake();
    const first = await snaps.take(-1, 'admin');
    expect(first.status).toBe('PENDING');
    expect(first.widenings.map(w => w.user)).toEqual(['H-BR', 'H-DOM']);
    expect(await snaps.approved(-1)).toBeUndefined();
    await snaps.approve(first.id, 'owner');
    const chart = await snaps.approved(-1);
    expect(chart?.units.find(u => u.id === '2')?.headUserId).toBe('H-BR');
  });

  it('approves at once a change that widens nobody, and holds one that does', async () => {
    const { t, snaps } = fake();
    await snaps.approve((await snaps.take(-1, 'admin')).id, 'owner');
    t.users = t.users.filter(u => u.public_id !== 'S-1');
    expect((await snaps.take(-1, 'admin')).status).toBe('APPROVED');
    t.users.push({ public_id: 'S-NEW', organization_id: 2, erp_user_code: 's-new', is_active: true });
    const held = await snaps.take(-1, 'admin');
    expect(held.status).toBe('PENDING');
    expect(held.widenings).toEqual([{ user: 'H-BR', gained: ['S-NEW'] }, { user: 'H-DOM', gained: ['S-NEW'] }]);
    expect((await snaps.approved(-1))?.members.map(m => m.userId)).not.toContain('S-NEW');
  });

  it('approves only the newest PENDING snapshot; an older one is superseded', async () => {
    const { snaps } = fake();
    const a = await snaps.take(-1, 'admin'), b = await snaps.take(-1, 'admin');
    await expect(snaps.approve(a.id, 'owner')).rejects.toEqual(new SnapshotError('BAD_STATE'));
    await expect(snaps.approve(99, 'owner')).rejects.toEqual(new SnapshotError('NOT_FOUND'));
    expect((await snaps.approve(b.id, 'owner')).status).toBe('APPROVED');
    await expect(snaps.approve(b.id, 'owner')).rejects.toEqual(new SnapshotError('BAD_STATE'));
  });

  it('keeps companies apart', async () => {
    const { snaps } = fake();
    await snaps.approve((await snaps.take(-1, 'admin')).id, 'owner');
    expect(await snaps.approved(-2)).toBeUndefined();
  });

  it('lets only admins take (config.edit) and approve (config.publish.scope)', async () => {
    const { snaps } = fake();
    const admin = new OrgChartAdmin(snaps);
    const user = (permissions: string[]) => ({ sub: 1, publicId: 'U', companyId: 1, permissions, roles: [] } as any);
    const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return (e as HttpException).getStatus(); } };
    expect(await status(admin.take(user([]), { companyId: -1 }))).toBe(403);
    expect(await status(admin.take(user(['config.edit']), { companyId: 'x' }))).toBe(400);
    const taken = await admin.take(user(['config.edit']), { companyId: -1 });
    expect(await status(admin.approve(user(['config.edit']), String(taken.id)))).toBe(403);
    expect(await status(admin.approve(user(['config.publish']), String(taken.id)))).toBe(403);
    expect(await status(admin.approve(user(['config.publish.scope']), 'abc'))).toBe(404);
    expect(await status(admin.approve(user(['config.publish.scope']), String(taken.id)))).toBe(200);
    expect(await status(admin.pending(user([]), '-1'))).toBe(403);
  });
});
