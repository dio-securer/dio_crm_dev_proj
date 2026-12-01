// F3-4 through the automatic API on the SQLite fake: free-text search and status counts, under row access and
// field permissions (a hidden field is never searched or counted). Synthetic company -1 only.
import type { PermissionGrants } from '@dio-crm/engine';
import { LEAD, caller, engineFixture, leadWorkflowOff, readMetadata } from '../../../test/support/engine-fixture';
import { countStatement, likeOf } from '../../database/crm-obj-sql';

const CO = -1;
const as = (userId: string, grants?: PermissionGrants) => caller(userId, CO, grants ? { grants } : {});
const names = (items: { values: Record<string, unknown> }[]) => items.map(i => i.values.hospital_name).sort();
const hidePhone: PermissionGrants = { sets: [{ key: 's', objects: { lead: { read: true, create: true, edit: true } }, fields: { lead: { '*': { read: true, edit: true } } } }],
  restrictions: [{ key: 'pii', fields: { lead: { phone: { read: true }, status: { read: true } } } }] };

async function seeded() {
  const fx = await engineFixture(leadWorkflowOff(readMetadata()));
  await fx.api.create(as('a'), 'lead', { ...LEAD, hospital_name: 'Seoul 100% Clinic', phone: '010-1' });
  await fx.api.create(as('a'), 'lead', { ...LEAD, hospital_name: 'Busan_Care', status: 'CONTACT_EXCLUDED', phone: '010-2' });
  await fx.api.create(as('a'), 'lead', { ...LEAD, hospital_name: 'Seoul Dental', phone: 'secret-77' });
  await fx.api.create(as('b'), 'lead', { ...LEAD, hospital_name: 'Seoul Other Owner' });
  return fx;
}

describe('free-text search (F3-4)', () => {
  it('finds a word in the readable text fields, only in rows the actor may see', async () => {
    const { api } = await seeded();
    expect(names((await api.list(as('a'), 'lead', { search: 'seoul' })).items)).toEqual(['Seoul 100% Clinic', 'Seoul Dental']);
    expect(names((await api.list(as('b'), 'lead', { search: 'Seoul' })).items)).toEqual(['Seoul Other Owner']);
  });

  it('matches %, _ and [ literally', async () => {
    const { api } = await seeded();
    expect(names((await api.list(as('a'), 'lead', { search: '100%' })).items)).toEqual(['Seoul 100% Clinic']);
    expect(names((await api.list(as('a'), 'lead', { search: '_' })).items)).toEqual(['Busan_Care']);
    expect(names((await api.list(as('a'), 'lead', { search: '%' })).items)).toEqual(['Seoul 100% Clinic']);
    expect(likeOf('a[b\\c')).toBe('%a\\[b\\\\c%');
  });

  it('never searches a field the actor cannot read', async () => {
    const { api } = await seeded();
    expect(names((await api.list(as('a'), 'lead', { search: 'secret-77' })).items)).toEqual(['Seoul Dental']);
    expect((await api.list(as('a', hidePhone), 'lead', { search: 'secret-77' })).items).toEqual([]);
  });

  it('refuses an empty, too long or non-text search', async () => {
    const { api } = await seeded();
    for (const search of ['', '   ', 'x'.repeat(101), ['a', 'b']]) await expect(api.list(as('a'), 'lead', { search })).rejects.toMatchObject({ status: 400, code: 'BAD_SEARCH' });
  });
});

describe('status counts (F3-4)', () => {
  it('counts the actor\'s rows per status, with the search applied', async () => {
    const { api } = await seeded();
    const all = await api.counts(as('a'), 'lead', { field: 'status' });
    expect(all.total).toBe(3);
    expect(Object.fromEntries(all.counts.map(c => [c.value, c.count]))).toEqual({ NEW: 2, CONTACT_EXCLUDED: 1 });
    const seoul = await api.counts(as('a'), 'lead', { field: 'status', search: 'Seoul' });
    expect(seoul.counts).toEqual([{ value: 'NEW', count: 2 }]);
    expect((await api.counts(as('b'), 'lead', { field: 'status' })).total).toBe(1);
  });

  it('counts only an enum field the actor can read', async () => {
    const { api } = await seeded();
    await expect(api.counts(as('a'), 'lead', { field: 'hospital_name' })).rejects.toMatchObject({ status: 400, code: 'BAD_COUNT_FIELD' });
    await expect(api.counts(as('a'), 'lead', {})).rejects.toMatchObject({ status: 400, code: 'BAD_COUNT_FIELD' });
    await expect(api.counts(as('a', hidePhone), 'lead', { field: 'status' })).rejects.toMatchObject({ status: 400, code: 'BAD_COUNT_FIELD' });
  });

  it('keeps the company and access conditions first in the count statement', () => {
    const shape = { key: 'lead', table: 'crm_obj_lead', fields: [{ key: 'status', column: 'status', type: 'enum' }] } as any;
    const s = countStatement(shape, { companyId: CO, actor: 'a' }, { kind: 'anyOf', terms: [{ field: 'status', values: ['x'] }] } as any, 'status');
    expect(s.text).toMatch(/WHERE \[company_id\] = @company AND \(\[f_status\] COLLATE Latin1_General_100_BIN2 IN \(@p0\)\)/);
    expect(s.text).toMatch(/GROUP BY \[f_status\]$/);
  });
});
