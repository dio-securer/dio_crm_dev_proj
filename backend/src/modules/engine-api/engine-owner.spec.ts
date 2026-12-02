// Many records' owner at once and the duplicate notice (F10-5). The owner change needs `lead.owner.change`, keeps every row
// inside the actor's access, and is all or none. Duplicates: counts of other records with the same key values, after the
// save, which stands. SQLite fake. SYNTHETIC.
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { MAX_OWNER_CHANGE, changeOwners } from './engine-owner';

const OBJECT = 'metadata/objects/lead/object.json';
const rep = caller('u1');
const boss = caller('u9', 1, { memberIds: ['u1', 'u2'], permissions: ['lead.owner.change'] });

async function setup(files = readMetadata()) {
  const f = await engineFixture(files);
  const api = f.api as any;
  const a = await api.create(rep, 'lead', { hospital_name: 'A' }), b = await api.create(rep, 'lead', { hospital_name: 'B' });
  return { api, ids: [a.id, b.id] };
}

describe('engine API: owner of many records (F10-5)', () => {
  it('changes every owner in one go, each row still inside the actor\'s access', async () => {
    const { api, ids } = await setup();
    expect((await api.ui(boss, 'lead', 'en-US')).access.ownerChange).toBe(true);
    expect((await api.ui(rep, 'lead', 'en-US')).access.ownerChange).toBe(false);
    expect(await changeOwners(api, boss, 'lead', { ids, owner: 'u2' })).toEqual({ changed: 2 });
    for (const id of ids) expect((await api.get(boss, 'lead', id)).values.owner_name).toBe('u2');
  });

  it('all or none: one row the actor would lose (or cannot see) and nothing changes; the failing record is named', async () => {
    const { api, ids } = await setup();
    await expect(changeOwners(api, boss, 'lead', { ids, owner: 'stranger' })).rejects.toMatchObject({ status: 403, code: 'ACCESS_DENIED', errors: [{ record: ids[0] }] });
    const hidden = await api.create(caller('u5'), 'lead', { hospital_name: 'C' });
    await expect(changeOwners(api, boss, 'lead', { ids: [...ids, hidden.id], owner: 'u2' })).rejects.toMatchObject({ status: 404, errors: [{ record: hidden.id }] });
    for (const id of ids) expect((await api.get(boss, 'lead', id)).values.owner_name).toBe('u1');
  });

  it('needs the permission, and a list of 1 to 200 different ids with an owner', async () => {
    const { api, ids } = await setup();
    await expect(changeOwners(api, caller('u9', 1, { memberIds: ['u1'] }), 'lead', { ids, owner: 'u1' })).rejects.toMatchObject({ status: 403, code: 'ACTION_DENIED' });
    for (const body of [{ ids: [], owner: 'u2' }, { ids: [ids[0], ids[0]], owner: 'u2' }, { ids: ['x'], owner: 'u2' }, { ids, owner: ' ' }, { ids: Array.from({ length: MAX_OWNER_CHANGE + 1 }, (_, i) => String(i + 1)), owner: 'u2' }, null]) {
      await expect(changeOwners(api, boss, 'lead', body)).rejects.toMatchObject({ status: 400, code: 'INVALID_OWNER_CHANGE' });
    }
  });
});

describe('engine API: duplicate notice (F10-5)', () => {
  const files = () => editJson(readMetadata(), OBJECT, d => { d.duplicateKeys = [['hospital_name', 'phone'], ['business_no']]; });
  it('counts other records with the same values per key, over the whole company; empty values are not compared', async () => {
    const f = await engineFixture(files());
    const api = f.api as any;
    await api.create(caller('u5'), 'lead', { hospital_name: 'Same', phone: '02-1', business_no: '1' });
    const first = await api.create(rep, 'lead', { hospital_name: 'Same', phone: '02-1' });
    expect(first.duplicates).toEqual([{ key: ['hospital_name', 'phone'], count: 1 }]);
    const second = await api.create(rep, 'lead', { hospital_name: 'Same', phone: '02-1', business_no: '1' });
    expect(second.duplicates).toEqual([{ key: ['hospital_name', 'phone'], count: 2 }, { key: ['business_no'], count: 1 }]);
    const lone = await api.create(rep, 'lead', { hospital_name: 'Lone' });
    expect(lone.duplicates).toBeUndefined();
    expect((await api.update(rep, 'lead', lone.id, { business_no: '1' })).duplicates).toEqual([{ key: ['business_no'], count: 2 }]);
    const other = await engineFixture(files());
    expect((await (other.api as any).create(caller('u1', 2), 'lead', { hospital_name: 'Same', phone: '02-1' })).duplicates).toBeUndefined();
  });
});
