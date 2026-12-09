// F3-1 synthetic checks of the ERP organisation import: the feed checks, and the SQL it sends in one transaction.
// The real SQL Server run is scripts/meta-db/seed-virtual-erp-org.mjs (owner's PC).
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { CRM_ORG_HEAD_SCHEMA, ErpFeedError, ErpOrgFeed, checkErpOrgFeed, importErpOrgFeed } from './erp-org-import';
import type { MetaQuery, MetaTransactional } from './crm-meta-version-store';

const feed = (): ErpOrgFeed => ({
  companyId: -1,
  units: [
    { erpOrgCode: 'br_a', parentErpOrgCode: 'div', name: 'A', type: 'BRANCH', headErpUserCode: 'h-a' },
    { erpOrgCode: 'dom', name: 'D', type: 'DOMESTIC', headErpUserCode: 'h-d' },
    { erpOrgCode: 'div', parentErpOrgCode: 'dom', name: 'V', type: 'DIVISION' },
  ],
  people: [
    { erpUserCode: 'h-d', name: 'HD', erpOrgCode: 'dom', loginId: 'h-d' },
    { erpUserCode: 'h-a', name: 'HA', erpOrgCode: 'br_a', loginId: 'h-a' },
    { erpUserCode: 's-1', name: 'S1', erpOrgCode: 'br_a', loginId: 's-1' },
  ],
});
const codes = (f: ErpOrgFeed) => checkErpOrgFeed(f).map(i => i.code);

function recorder(companyExists = true) {
  const log: { text: string; params: Record<string, unknown> }[] = [];
  let tx = 0;
  const query: MetaQuery = async (text, params = {}) => {
    log.push({ text, params });
    if (text.startsWith('SELECT company_id')) return { recordset: companyExists ? [{ company_id: params.company }] : [] };
    if (text.includes('@@ROWCOUNT')) return { recordset: [{ n: 0 }] };
    return { recordset: [] };
  };
  const db: MetaTransactional = { transaction: async work => { tx += 1; return work(query); } };
  return { db, log, tx: () => tx };
}

describe('ERP organisation import (F3-1)', () => {
  it('accepts a good feed', () => expect(checkErpOrgFeed(feed())).toEqual([]));

  it('refuses unknown parents, heads and units, duplicates, cycles and unsafe codes', () => {
    const f1 = feed(); f1.units[0].parentErpOrgCode = 'nope'; expect(codes(f1)).toContain('UNKNOWN_PARENT');
    const f2 = feed(); f2.units[1].headErpUserCode = 'ghost'; expect(codes(f2)).toContain('UNKNOWN_HEAD');
    const f3 = feed(); f3.people[2].erpOrgCode = 'nope'; expect(codes(f3)).toContain('UNKNOWN_UNIT');
    const f4 = feed(); f4.units.push({ ...f4.units[0] }); expect(codes(f4)).toContain('DUPLICATE_UNIT');
    const f5 = feed(); f5.people.push({ ...f5.people[0], loginId: 'other' }); expect(codes(f5)).toContain('DUPLICATE_PERSON');
    const f6 = feed(); f6.units[1].parentErpOrgCode = 'br_a'; expect(codes(f6)).toContain('CYCLE');
    const f7 = feed(); f7.units[0].erpOrgCode = 'a(b'; expect(codes(f7)).toContain('BAD_CODE');
    const f8 = feed(); f8.people[2].loginId = 'h-a'; expect(codes(f8)).toContain('BAD_LOGIN');
    const f9 = feed(); f9.units[2].name = ' '; expect(codes(f9)).toContain('BAD_NAME');
    expect(codes({ companyId: 1.5, units: [], people: [] })).toEqual(expect.arrayContaining(['BAD_COMPANY', 'NO_UNITS']));
  });

  it('writes nothing for a bad feed', async () => {
    const r = recorder(), f = feed(); f.units[0].parentErpOrgCode = 'nope';
    await expect(importErpOrgFeed(r.db, f)).rejects.toBeInstanceOf(ErpFeedError);
    expect(r.tx()).toBe(0);
  });

  it('never creates a company', async () => {
    const r = recorder(false);
    await expect(importErpOrgFeed(r.db, feed())).rejects.toThrow('UNKNOWN_COMPANY');
    expect(r.log.some(l => /INSERT|MERGE|UPDATE|DELETE/.test(l.text))).toBe(false);
  });

  it('writes in one transaction: parents before children, people, narrowing, then heads', async () => {
    const r = recorder();
    const out = await importErpOrgFeed(r.db, feed());
    expect(r.tx()).toBe(1);
    expect(out).toEqual({ units: 3, people: 3, heads: 2, deactivatedUnits: 0, deactivatedPeople: 0 });
    expect(r.log[1].text).toBe(CRM_ORG_HEAD_SCHEMA);
    const units = r.log.filter(l => l.text.startsWith('MERGE INTO crm_organization')).map(l => l.params.code);
    expect(units).toEqual(['dom', 'div', 'br_a']);
    const kinds = r.log.map(l => l.text.split(/\s/)[0]);
    const last = (k: string) => kinds.lastIndexOf(k), first = (k: string) => kinds.indexOf(k);
    expect(last('MERGE')).toBeLessThan(first('WITH'));
    expect(first('DELETE')).toBeGreaterThan(last('WITH'));
    expect(r.log.filter(l => l.text.startsWith('INSERT INTO crm_org_head')).map(l => [l.params.code, l.params.head])).toEqual([['br_a', 'h-a'], ['dom', 'h-d']]);
    for (const l of r.log.filter(x => x.text.startsWith('INSERT INTO crm_org_head'))) expect(l.text).toMatch(/u\.is_active = true AND u\.deleted_yn = false/);
    for (const l of r.log.slice(1)) if (!l.text.startsWith('CREATE TABLE IF NOT EXISTS')) expect(l.params.company).toBe(-1);
    const narrow = r.log.filter(l => l.text.startsWith('WITH gone AS (UPDATE'));
    expect(narrow.map(l => JSON.parse(String(l.params.codes)))).toEqual([['br_a', 'dom', 'div'], ['h-d', 'h-a', 's-1']]);
    expect(r.log.some(l => /\bDROP\b|\bTRUNCATE\b|DELETE FROM crm_(user|organization)/.test(l.text))).toBe(false);
  });

  it('builds the virtual feed from the repository chart, only for a negative company', () => {
    const dir = path.resolve(__dirname, '../../../scripts/meta-db');
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `import { feedFromChart, readChart } from './seed-virtual-erp-org.mjs';
      const chart = readChart(); const f = feedFromChart(chart); let refused = '';
      try { feedFromChart(chart, 7); } catch (e) { refused = e.message; }
      console.log(JSON.stringify({ f, chart, refused }));`], { cwd: dir, encoding: 'utf8' }));
    expect(out.refused).toMatch(/negative/);
    expect(checkErpOrgFeed(out.f)).toEqual([]);
    expect(out.f.companyId).toBe(-1);
    expect(out.f.units.map((u: any) => u.erpOrgCode).sort()).toEqual(out.chart.units.map((u: any) => u.id).sort());
    for (const u of out.chart.units) expect(out.f.units.find((x: any) => x.erpOrgCode === u.id).headErpUserCode).toBe(u.headUserId);
    for (const m of out.chart.members) expect(out.f.people).toContainEqual(expect.objectContaining({ erpUserCode: m.userId, erpOrgCode: m.unitId }));
    expect(out.f.units.find((u: any) => u.erpOrgCode === 'dom').type).toBe('DOMESTIC');
    expect(out.f.units.find((u: any) => u.erpOrgCode === 'br_gangnam').type).toBe('BRANCH');
  });
});
