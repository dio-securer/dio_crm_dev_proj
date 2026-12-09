// F13a-3: the statements of the engine store whose own specs answer from memory are run here on a PostgreSQL engine
// (PGlite) over the real schema scripts: version store, lookup tables, ERP organisation import, chart snapshots, people.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { testDb } from '../../test/support/pglite-db';
import { MENU_LOOKUP_FILL, TERM_LOOKUP_FILL, syncPublishedLookups } from './crm-meta-lookup';
import { pointerQuery, readPublishedPointer } from './crm-meta-published';
import { applyCrmMetaSchema, metaVersionTx } from './crm-meta-version-store';
import { CrmPeople } from './crm-people';
import { ORG_ROWS_SQL, importErpOrgFeed } from './erp-org-import';
import type { ErpOrgFeed } from './erp-org-import';
import { OrgChartSnapshots } from './org-chart-snapshots';

const root = resolve(__dirname, '../../../database/postgres');
const scripts = (dir: string) => readdirSync(join(root, dir)).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(join(root, dir, f), 'utf8'));
async function schema() {
  const db = testDb();
  for (const s of [...scripts('migrations'), ...scripts('seeds')]) await db.exec(s);
  return db;
}
const feed = (): ErpOrgFeed => ({
  companyId: 1,
  units: [
    { erpOrgCode: 'dom', name: 'D', type: 'DOMESTIC', headErpUserCode: 'h-d' },
    { erpOrgCode: 'br_a', parentErpOrgCode: 'dom', name: 'A', type: 'BRANCH', headErpUserCode: 'h-a' },
  ],
  people: [
    { erpUserCode: 'h-d', name: 'HD', erpOrgCode: 'dom', loginId: 'h-d' },
    { erpUserCode: 'h-a', name: 'HA', erpOrgCode: 'br_a', loginId: 'h-a' },
    { erpUserCode: 's-1', name: 'Kim Sales', erpOrgCode: 'br_a', loginId: 's-1' },
  ],
});

describe('engine store statements on PostgreSQL', () => {
  it('version store: schema twice, insert, list, pointer with both locks, lookups', async () => {
    const db = await schema();
    await applyCrmMetaSchema(db);
    await applyCrmMetaSchema(db);
    const id = await db.transaction(async q => {
      const tx = metaVersionTx(q);
      expect(await tx.lockPointer()).toBeUndefined();
      const v = await tx.insert({ status: 'published', files: [], createdBy: 't', createdAt: '2026-12-01T00:00:00.000Z', publishedAt: '2026-12-01T00:00:01.000Z' } as never);
      await tx.setPointer(v);
      expect((await tx.get(v))?.createdAt).toBe('2026-12-01T00:00:00.000Z');
      expect((await tx.list(10)).map(x => x.id)).toEqual([v]);
      expect(await tx.list(10, v)).toEqual([]);
      await q(pointerQuery('shared'));
      await q(pointerQuery('update'));
      return v;
    });
    expect((await readPublishedPointer(db))?.id).toBe(id);
    await db.transaction(async q => {
      await syncPublishedLookups(q, id, []);
      await q(MENU_LOOKUP_FILL, { versionId: id, rows: JSON.stringify([{ menu_id: 'lead', parent_id: null, label_key: 'menu.lead', sort_order: 1, icon: null, object_key: 'lead', route: null, mobile_slot: 1, company_codes: '01', feature_key: null, permission: null, is_active: true }]) });
      await q(TERM_LOOKUP_FILL, { versionId: id, rows: JSON.stringify([{ term_key: 'menu.lead', locale: 'ko-KR', term_text: '리드' }]) });
    });
    expect(await db.rows('SELECT menu_id, version_id, is_active FROM crm_meta_menu')).toEqual([{ menu_id: 'lead', version_id: id, is_active: true }]);
    expect((await db.one('SELECT term_text FROM crm_meta_term')).term_text).toBe('리드');
  }, 60000);

  it('ERP organisation import: writes, is repeatable, and narrows what the feed no longer has', async () => {
    const db = await schema();
    expect(await importErpOrgFeed(db, feed())).toEqual({ units: 2, people: 3, heads: 2, deactivatedUnits: 0, deactivatedPeople: 0 });
    expect(await importErpOrgFeed(db, feed())).toEqual({ units: 2, people: 3, heads: 2, deactivatedUnits: 0, deactivatedPeople: 0 });
    expect((await db.one('SELECT count(*)::int n FROM crm_user')).n).toBe(3);
    const less = feed(); less.people.pop();
    expect(await importErpOrgFeed(db, less)).toMatchObject({ deactivatedPeople: 1, deactivatedUnits: 0 });
    expect((await db.one("SELECT is_active FROM crm_user WHERE login_id = 's-1'")).is_active).toBe(false);
    const orgs = (await db.query(ORG_ROWS_SQL.orgs, { company: 1 })).recordset;
    expect(orgs.map(o => o.erp_org_code).sort()).toEqual(['br_a', 'dom']);
    expect((await db.query(ORG_ROWS_SQL.users, { company: 1 })).recordset).toHaveLength(3);
    expect((await db.query(ORG_ROWS_SQL.heads, { company: 1 })).recordset).toHaveLength(2);
  }, 60000);

  it('chart snapshots: none, then pending, approved, and read back', async () => {
    const db = await schema();
    await importErpOrgFeed(db, feed());
    const snaps = new OrgChartSnapshots(db);
    expect(await snaps.approved(1)).toBeUndefined();
    const first = await snaps.take(1, 'admin');
    expect(first.status).toBe('PENDING');
    expect(await snaps.pending(1)).toHaveLength(1);
    expect((await snaps.approve(first.id, 'boss')).status).toBe('APPROVED');
    expect((await snaps.approved(1))?.units.length).toBe(2);
    expect((await snaps.take(1, 'admin')).status).toBe('APPROVED');
  }, 60000);

  it('people: search ignores letter case, names by id, active check', async () => {
    const db = await schema();
    await importErpOrgFeed(db, feed());
    const people = new CrmPeople(db as never);
    const hits = await people.search(1, 'kim', 5);
    expect(hits.map(h => h.name)).toEqual(['Kim Sales']);
    expect(hits[0].unit).toBe('A');
    expect((await people.search(1, '', 2))).toHaveLength(2);
    expect(await people.search(1, '%', 5)).toEqual([]);
    const id = hits[0].id;
    expect([...(await people.names(1, [id, 'not-a-guid'])).values()]).toEqual(['Kim Sales']);
    expect((await people.active(1, [id])).size).toBe(1);
  }, 60000);
});
