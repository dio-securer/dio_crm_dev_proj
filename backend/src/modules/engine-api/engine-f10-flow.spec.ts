// The F10 real-database check's flow (scripts/meta-db/run-f10-check.mjs) on the SQLite fake, with the virtual org chart of
// company -1, the repository settings as they are (the F10 lead) and a stub people source that knows the chart's members:
// the UI model, the user picker, formats, the duplicate notice, the owner change of many leads, the district under its province, the key person rule through the stage action,
// and the exclusion reason as a choice. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PeopleSource } from '../../database/crm-people';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { searchUsers } from './engine-user-check';
import { changeOwners } from './engine-owner';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const members: string[] = [...chart.members.map((m: { userId: string }) => m.userId), ...chart.units.map((u: { headUserId?: string }) => u.headUserId).filter(Boolean)].map((id: string) => id.toUpperCase());
const people: PeopleSource = {
  names: async () => new Map(),
  search: async () => members.map(id => ({ id, name: id, unit: null })),
  active: async (company, ids) => new Set(company === -1 ? ids.map(i => i.toUpperCase()).filter(i => members.includes(i)) : []),
};
const errorsOf = async (work: () => Promise<unknown>, status: number, code: string) => {
  const e: any = await work().then(() => undefined, err => err);
  expect({ status: e?.status, code: e?.code }).toEqual({ status, code });
  return e.errors as { code: string; field: string }[];
};

describe('F10 flow on company -1 (synthetic twin of run-f10-check.mjs)', () => {
  it('stage bar, tabs, choices, formats, the linked district, the key person rule and the exclusion reason', async () => {
    const { api } = await engineFixture(readMetadata({ security: true, lead: 'real' }), { approved: async () => chart }, people);
    const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] });
    const ui = await api.ui(rep, 'lead', 'ko-KR');
    expect(ui.stages?.details.length).toBe(4);
    expect(ui.stages!.details.every(d => d.keyFields.length > 0 && !!d.guide)).toBe(true);
    expect(ui.screens.find(s => s.key === 'detail')?.tabs.map(t => t.id)).toEqual(['basic', 'hospital', 'hira', 'exclusion']);
    const reason = ui.actions.find(a => a.key === 'exclude')?.inputs?.find(i => i.key === 'reason');
    expect([reason?.type, reason?.required, reason?.options?.map(o => o.code)]).toEqual(['enum', true, ['NOT_INTERESTED', 'NOT_FIT', 'OTHER']]);
    expect((await searchUsers(people, -1, '')).items.some(p => p.id === 'V-SALES-GANGNAM-1')).toBe(true);

    const bad = await errorsOf(() => api.create(rep, 'lead', { hospital_name: 'F10', phone: '010', business_no: '123-45-67890', keyman_email: 'nope' }), 400, 'INVALID_RECORD');
    expect(bad.filter(e => e.code === 'BAD_FORMAT').map(e => e.field).sort()).toEqual(['business_no', 'keyman_email', 'phone']);
    const lead = await api.create(rep, 'lead', { hospital_name: 'F10', phone: '01012345678', business_no: '1234567891', sido: '11', sigungu: '11680', keyman_type: 'DOCTOR' });
    expect([lead.values.owner_name, lead.values.phone, lead.values.business_no, lead.values.status]).toEqual(['v-sales-gangnam-1', '010-1234-5678', '123-45-67891', 'NEW']);
    const twin: any = await api.create(rep, 'lead', { hospital_name: 'F10', phone: '010-1234-5678' });
    expect(twin.duplicates).toEqual([{ key: ['hospital_name', 'phone'], count: 1 }]);
    const unit = chart.members.find((m: any) => m.userId === 'v-sales-gangnam-1').unitId;
    const headId = chart.units.find((u: any) => u.id === unit).headUserId, head = caller(headId, -1, { roles: ['BRANCH_MANAGER'] });
    const ids = [lead.id, twin.id];
    expect((await api.ui(rep, 'lead', 'en-US')).access.ownerChange).toBe(false);
    await expect(changeOwners(api, rep, 'lead', { ids, owner: headId })).rejects.toMatchObject({ status: 403 });
    expect(await changeOwners(api, head, 'lead', { ids, owner: headId })).toEqual({ changed: 2 });
    expect(await changeOwners(api, head, 'lead', { ids, owner: 'v-sales-gangnam-1' })).toEqual({ changed: 2 });
    expect(await errorsOf(() => api.update(rep, 'lead', lead.id, { sido: '26' }), 400, 'INVALID_RECORD')).toEqual([{ code: 'PARENT_MISMATCH', field: 'sigungu' }]);
    expect(await errorsOf(() => api.update(rep, 'lead', lead.id, { keyman_type: 'DENTIST' }), 400, 'INVALID_RECORD')).toEqual([{ code: 'BAD_ENUM', field: 'keyman_type' }]);

    expect((await api.action(rep, 'lead', lead.id, 'to_first_visit', {})).values.status).toBe('FIRST_VISIT');
    expect(await errorsOf(() => api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {}), 400, 'RULE_REFUSED')).toMatchObject([{ code: 'RULE_REQUIRED', field: 'keyman_surname' }]);
    await api.update(rep, 'lead', lead.id, { keyman_surname: 'F10' });
    expect((await api.action(rep, 'lead', lead.id, 'to_keyman_meeting', {})).values.status).toBe('KEYMAN_MEETING');
    expect(await errorsOf(() => api.action(rep, 'lead', lead.id, 'exclude', { reason: 'closed' }), 400, 'INVALID_ACTION_INPUT')).toEqual([{ code: 'BAD_ENUM', field: 'reason' }]);
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('KEYMAN_MEETING');
  });
});
