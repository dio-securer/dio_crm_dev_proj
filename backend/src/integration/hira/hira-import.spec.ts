// REQ-7: the HIRA prospects run on the PGlite database with the repository settings (the lead as it is): the sample list
// (backend/test/fixtures/hira) against accounts and leads, the ERP area owner rows copied as the ERP worker would
// (crm_erp_row, SDA910_CRM), CRM users by ERP employee number. A dry run writes nothing; a run makes the new leads with
// their owners; the next run follows the area table for untouched NEW leads, marks a clinic gone from the list and
// clears the mark when it is back. SYNTHETIC: no HIRA, ERP or real database is involved.
import fs from 'node:fs';
import path from 'node:path';
import { engineFixture, readMetadata, NOW } from '../../../test/support/engine-fixture';
import { PublishedModels } from '../../modules/engine-api/published-model';
import { recordTx } from '../../database/crm-obj-store';
import { copyAreaRows, itemsOfFile } from '../../hira-worker-main';
import { runHiraImport } from './hira-import';

const FIX = path.resolve(__dirname, '../../../test/fixtures/hira');
const ITEMS = itemsOfFile(fs.readFileSync(path.join(FIX, 'dental-sample.json'), 'utf8'));
const AREA = JSON.parse(fs.readFileSync(path.join(FIX, 'area-owner-sample.json'), 'utf8')) as Record<string, string | null>[];
const U = (n: number) => `a0000000-0000-4000-8000-00000000000${n}`;
const OLD = `CREATE TABLE crm_company (company_id BIGINT PRIMARY KEY, company_code VARCHAR(20));
CREATE TABLE crm_user (user_id BIGINT PRIMARY KEY, public_id UUID NOT NULL, company_id BIGINT, login_id VARCHAR(100), erp_user_code VARCHAR(50),
  is_active BOOLEAN NOT NULL DEFAULT true, deleted_yn BOOLEAN NOT NULL DEFAULT false);
INSERT INTO crm_company VALUES (1, '01'), (2, 'TEST2');
INSERT INTO crm_user (user_id, public_id, company_id, login_id, erp_user_code) VALUES (1, '${U(1)}', 1, 'sales1', 'E001'), (2, '${U(2)}', 1, 'sales2', 'E002'),
  (3, '${U(3)}', 1, 'sales3', 'E003'), (4, '${U(4)}', 1, 'manager', NULL), (5, '${U(5)}', 1, 'sales9', NULL);`;

async function setup() {
  const f = await engineFixture(readMetadata({ lead: 'real' }));
  await f.db.exec(OLD);
  const published = new PublishedModels(f.ports);
  const p = (await published.current())!;
  const lead = await p.shape('lead'), account = await p.shape('account');
  const scope = { companyId: 1, actor: 'test' };
  await f.db.transaction(async q => {
    const tx = recordTx(q, NOW);
    await tx.insert(account, scope, { name: '시험바른치과', encrypted_institution_code: 'SYNTH-A001' });
    await tx.insert(account, scope, { name: '시험푸른치과의원', address: '서울 중랑구 망우로 30, 2층', phone: '02-999-9999' });
    await tx.insert(account, scope, { name: '다른이름치과', address: '서울특별시 중랑구 망우로 40' });
    await tx.insert(lead, scope, { hospital_name: '시험밝은 치과의원', status: 'NEW', phone: '021110002' });
  });
  // As the ERP worker copies them (the trial copy of --area-file writes the same rows).
  const area = (rows: Record<string, string | null>[]) => copyAreaRows(f.db, rows);
  await area(AREA);
  let tick = Date.parse('2026-12-10T03:00:00.000Z');
  const run = (apply: boolean, items = ITEMS, company = 1) => runHiraImport(f.db, () => published.current(), items,
    { companyId: company, apply, runId: `t${tick}`, now: () => new Date(tick += 1000), unassignedOwnerLogin: 'manager' });
  const leads = async () => (await f.db.rows(`SELECT id, f_hospital_name AS name, f_owner_name AS owner, f_hira_assign AS assign, f_hira_check AS chk,
    f_status AS status, f_lead_source AS source, f_sido AS sido, f_sigungu AS sigungu, f_hospital_type AS type, to_char(f_open_date, 'YYYY-MM-DD') AS open FROM crm_obj_lead ORDER BY id`)) as any[];
  return { f, run, leads, area, lead, scope };
}

describe('HIRA prospects run (REQ-7)', () => {
  it('a dry run counts and writes nothing; the feature must be on for the company', async () => {
    const s = await setup();
    const before = await s.leads();
    const r = await s.run(false);
    expect(r).toMatchObject({ items: 10, clinics: 9, skipped: 1, duplicate: { CODE: 1, NAME_PHONE: 1, NAME_ADDRESS: 1 }, created: 6, check: 1,
      assigned: 4, unassigned: { NO_AREA_OWNER: 1, NO_CRM_USER: 1 }, refused: {}, areaRows: 5 });
    expect(await s.leads()).toEqual(before);
    expect(await s.f.db.tables()).not.toContain('crm_hira_clinic');
    await expect(s.run(false, ITEMS, 2)).rejects.toMatchObject({ code: 'HIRA_FEATURE_OFF' });
  });

  it('makes the new clinics leads with their owners, then follows the area table, closes and reopens', async () => {
    const s = await setup();
    const first = await s.run(true);
    expect(first).toMatchObject({ created: 6, check: 1, assigned: 4, unassigned: { NO_AREA_OWNER: 1, NO_CRM_USER: 1 } });
    const made = (await s.leads()).filter(l => l.source === 'HIRA');
    const by = (name: string) => made.find(l => l.name === name);
    expect(made.map(l => l.name).sort()).toEqual(['시험새싹치과의원', '시험세종치과의원', '시험수원치과병원', '시험인천치과의원', '시험장안치과의원', '시험하늘치과의원']);
    expect(by('시험하늘치과의원')).toMatchObject({ owner: U(1), assign: 'AUTO', status: 'NEW', sido: '11', type: 'V01', chk: null });
    expect(by('시험새싹치과의원')).toMatchObject({ owner: U(1), chk: 'CHECK_NEEDED' });
    expect([by('시험수원치과병원').owner, by('시험장안치과의원').owner].sort()).toEqual([U(2), U(3)]);
    expect(by('시험수원치과병원')).toMatchObject({ sido: '41', sigungu: '41111', type: 'V02' });
    expect(by('시험세종치과의원')).toMatchObject({ owner: U(4), assign: 'UNASSIGNED', sido: '36', sigungu: '36110' });
    expect(by('시험인천치과의원')).toMatchObject({ owner: U(4), assign: 'UNASSIGNED' });
    expect(by('시험하늘치과의원').open).toBe('2026-11-01');
    const raw = await s.f.db.rows('SELECT outcome, COUNT(*) AS n FROM crm_hira_clinic GROUP BY outcome ORDER BY outcome');
    expect(raw.map(x => `${x.outcome} ${x.n}`)).toEqual(['CHECK 1', 'DUPLICATE 3', 'NEW 5']);

    // The same list again: nothing new, nothing moves.
    expect(await s.run(true)).toMatchObject({ created: 0, reassigned: 0, closedSuspect: 0, duplicate: {} });

    // ERP: E001 leaves 중랑구 (E002 stays), E009 becomes a CRM user. A rep moved one lead on, another took one over by hand.
    await s.area(AREA.map(r => (r.emp_no === 'E001' && r.sggu_cd === '110019' ? { ...r, to_dt: '20261209' } : r)));
    await s.f.db.exec(`UPDATE crm_user SET erp_user_code = 'E009' WHERE user_id = 5`);
    await s.f.db.transaction(async q => {
      const tx = recordTx(q, NOW);
      const get = async (name: string) => (await tx.getForUpdate(s.lead, s.scope, { kind: 'all' }, Number(by(name).id)))!;
      await tx.update(s.lead, s.scope, await get('시험새싹치과의원'), { status: 'FIRST_VISIT' });
      await tx.update(s.lead, s.scope, await get('시험장안치과의원'), { owner_name: U(1) });
    });
    const second = await s.run(true, ITEMS.filter(i => i.ykiho !== 'SYNTH-H008'));
    expect(second).toMatchObject({ created: 0, reassigned: 2, closedSuspect: 1, reopened: 0 });
    const now = await s.leads(), at = (name: string) => now.find(l => l.name === name);
    expect(at('시험하늘치과의원')).toMatchObject({ owner: U(2), assign: 'AUTO' });
    expect(at('시험인천치과의원')).toMatchObject({ owner: U(5), assign: 'AUTO' });
    expect(at('시험새싹치과의원')).toMatchObject({ owner: U(1), status: 'FIRST_VISIT' });
    expect(at('시험장안치과의원')).toMatchObject({ owner: U(1) });
    expect(at('시험세종치과의원')).toMatchObject({ chk: 'CLOSED_SUSPECT', owner: U(4) });

    const third = await s.run(true);
    expect(third).toMatchObject({ created: 0, reopened: 1, closedSuspect: 0 });
    expect((await s.leads()).find(l => l.name === '시험세종치과의원')).toMatchObject({ chk: null });
  });
});
