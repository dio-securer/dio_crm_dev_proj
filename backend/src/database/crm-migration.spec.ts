// Moving old leads (F9-3) on the SQLite fake: the old crm_lead and crm_user tables of company -1 next to the engine;
// a dry run writes no record, a run creates records and links, a second run finds every row the same, a changed old row
// updates only its changed fields (with change rows), a record changed in the engine or gone is a conflict, never
// overwritten; refused and deleted rows are reported and not moved. The old table is only read. SYNTHETIC.
import { PublishedModels } from '../modules/engine-api/published-model';
import { caller, engineFixture } from '../../test/support/engine-fixture';
import { runMigration } from './crm-migration';

const OWNER = 'A0000000-0000-4000-8000-000000000001';
const OLD = `CREATE TABLE crm_user (user_id INTEGER PRIMARY KEY, public_id TEXT, company_id INTEGER, deleted_yn BOOLEAN);
CREATE TABLE crm_lead (lead_id INTEGER PRIMARY KEY, public_id TEXT, company_id INTEGER, owner_user_id INTEGER, status TEXT, lead_source TEXT,
  hospital_name TEXT, phone TEXT, address TEXT, sido TEXT, sigungu TEXT, eupmyeondong TEXT, latitude REAL, longitude REAL, provider_no TEXT,
  encrypted_provider_no TEXT, open_date TEXT, business_no TEXT, keyman_name TEXT, keyman_type TEXT, keyman_mobile TEXT, keyman_email TEXT,
  school TEXT, cohort TEXT, major TEXT, main_system TEXT, sub_system TEXT, contact_exclude_reason TEXT, hira_sync_exclude_yn INTEGER,
  deleted_yn INTEGER, created_at TEXT, updated_at TEXT);`;
const lead = (id: number, more: Record<string, unknown> = {}) => ({ lead_id: id, public_id: `b000000${id}-0000-4000-8000-00000000000${id}`, company_id: -1,
  owner_user_id: 1, status: 'NEW', lead_source: 'HIRA', hospital_name: `Clinic ${id}`, phone: '02', sido: 'Seoul', open_date: '2019-03-04',
  keyman_name: 'Kim', school: 'S', hira_sync_exclude_yn: 0, deleted_yn: 0, provider_no: 'P', created_at: '2020-01-01T00:00:00Z', updated_at: '2021-01-01T00:00:00Z', ...more });

async function setup() {
  const f = await engineFixture();
  await f.db.exec(OLD);
  (await f.db.rows('INSERT INTO crm_user VALUES (1, ?, -1, false), (2, ?, -1, true)', OWNER, 'A0000000-0000-4000-8000-000000000002'));
  const put = async (row: Record<string, unknown>) => {
    const keys = Object.keys(row);
    (await f.db.rows(`INSERT INTO crm_lead (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map(k => row[k] as any)));
  };
  await put(lead(1, { status: 'KEYMAN_MEETING' }));
  await put(lead(2, { status: 'CONVERTED', owner_user_id: 2 }));
  await put(lead(3, { status: 'LOST' }));
  await put(lead(4, { deleted_yn: 1, status: 'LOST' }));
  await put(lead(5, { owner_user_id: null, hospital_name: '  ' }));
  const published = new PublishedModels(f.ports);
  let tick = Date.parse('2026-11-27T00:00:00.000Z');
  const run = (apply: boolean, runId: string) => runMigration(f.db, () => published.current(), { objectKey: 'lead', companyId: -1, apply, runId, batch: 2, now: () => new Date(tick += 1000) });
  const records = async () => (await f.db.rows('SELECT * FROM crm_obj_lead ORDER BY id')) as any[];
  const links = async () => (await f.db.rows('SELECT * FROM crm_migration_link ORDER BY id')) as any[];
  return { f, run, records, links, oldRows: async () => (await f.db.rows('SELECT * FROM crm_lead ORDER BY lead_id')) };
}

describe('moving old leads into the engine (F9-3)', () => {
  it('dry run decides and reports, writes no record and no link', async () => {
    const s = await setup();
    const before = JSON.stringify((await s.oldRows()));
    const r = await s.run(false, 'dry');
    expect(r.counts).toMatchObject({ NEW: 2, DELETED: 1, REFUSED: 2, SAME: 0 });
    expect(r.refusals).toEqual({ 'UNKNOWN_CODE status': 1, 'REQUIRED hospital_name': 1 });
    expect(r.notes).toEqual({ OWNER_UNKNOWN: 1, CONVERTED_LINK_DROPPED: 1 });
    expect(r.examples.map(e => `${e.outcome} ${e.name ?? ''}`)).toEqual(['REFUSED Clinic 3', 'DELETED Clinic 4', 'REFUSED ']);
    expect((await s.records())).toEqual([]);
    expect((await s.f.db.tables())).not.toContain('crm_migration_link');
    expect(JSON.stringify((await s.oldRows()))).toBe(before);
    await s.run(true, 'r1');
    const again = await s.run(false, 'dry2');
    expect(again.counts).toMatchObject({ SAME: 2, NEW: 0 });
  });

  it('refuses to run when the published object lacks a mapped field', async () => {
    const s = await setup();
    const { runMigration: run } = await import('./crm-migration');
    const bad = async () => ({ ...(await new PublishedModels(s.f.ports).current())!, model: { ...(await new PublishedModels(s.f.ports).current())!.model, field: () => undefined } as any });
    await expect(run(s.f.db, bad, { objectKey: 'lead', companyId: -1, apply: false, runId: 'x' })).rejects.toMatchObject({ code: expect.stringMatching(/^MIGRATION_FIELDS_MISSING hospital_name,/) });
  });

  it('moves, then finds the same; a changed old row updates its fields; engine edits and gone records are conflicts', async () => {
    const s = await setup();
    const before = JSON.stringify((await s.oldRows()));
    const first = await s.run(true, 'r1');
    expect(first.counts).toMatchObject({ NEW: 2, REFUSED: 2, DELETED: 1 });
    const [a, b] = (await s.records());
    expect((await s.links()).map(l => [l.source_id, l.record_id, l.run_id])).toEqual([[lead(1).public_id.toUpperCase(), a.id, 'r1'], [lead(2).public_id.toUpperCase(), b.id, 'r1']]);
    expect(JSON.stringify((await s.oldRows()))).toBe(before);
    const rep = caller(OWNER, -1, { roles: ['SALES_REP'] });
    const got = await s.f.api.get(rep, 'lead', String(a.id));
    expect(got.values).toMatchObject({ hospital_name: 'Clinic 1', status: 'KEYMAN_MEETING', owner_name: OWNER, keyman_surname: 'Kim', keyman_school: 'S',
      lead_source: 'HIRA', open_date: '2019-03-04', hira_sync_exclude_yn: false, phone: '02' });
    expect(a.created_by).toBe('migration:r1');

    expect((await s.run(true, 'r2')).counts).toMatchObject({ NEW: 0, SAME: 2, UPDATE: 0 });
    expect((await s.records())).toHaveLength(2);

    (await s.f.db.rows("UPDATE crm_lead SET phone = '031' WHERE lead_id = 1"));
    const changes = async () => ((await s.f.db.one('SELECT COUNT(*) AS n FROM crm_record_change WHERE record_id = ?', a.id)) as any).n;
    const logged = await changes();
    expect((await s.run(true, 'r3')).counts).toMatchObject({ UPDATE: 1, SAME: 1 });
    expect((await s.f.api.get(rep, 'lead', String(a.id))).values.phone).toBe('031');
    expect(await changes()).toBe(logged + 1);

    await s.f.api.update(rep, 'lead', String(a.id), { phone: '032' });
    (await s.f.db.rows("UPDATE crm_lead SET phone = '033' WHERE lead_id = 1"));
    (await s.f.db.rows('DELETE FROM crm_obj_lead WHERE id = ?', b.id));
    const last = await s.run(true, 'r4');
    expect(last.counts).toMatchObject({ CONFLICT_EDITED: 1, CONFLICT_MISSING: 1, NEW: 0 });
    expect((await s.f.api.get(rep, 'lead', String(a.id))).values.phone).toBe('032');
    expect((await s.records())).toHaveLength(1);
  });
});
