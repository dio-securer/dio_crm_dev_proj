// Record names (F11-2) through the engine API: the picker's lookup by name under row access and a parent reference, and
// the names of the records a read or a list points at (null for a record the caller cannot read). SQLite fake. SYNTHETIC.
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { LOOKUP_LIMIT, lookupRecords } from './engine-lookup';

const u1 = caller('u1'), u2 = caller('u2');

describe('engine API: record names (F11-2)', () => {
  it('looks records up by name, only those the caller can read, at most 20, sorted by name', async () => {
    const { api } = await engineFixture();
    for (const name of ['Seoul B', 'Seoul A', 'Busan']) await api.create(u1, 'account', { name });
    await api.create(u2, 'account', { name: 'Seoul C' });
    expect((await lookupRecords(api, u1, 'account', { q: ' seoul ' })).items.map(h => h.name)).toEqual(['Seoul A', 'Seoul B']);
    expect((await lookupRecords(api, u1, 'account', {})).items.map(h => h.name)).toEqual(['Busan', 'Seoul A', 'Seoul B']);
    expect((await lookupRecords(api, u2, 'account', { q: 'Seoul' })).items.map(h => h.name)).toEqual(['Seoul C']);
    for (let i = 0; i < 25; i++) await api.create(u1, 'account', { name: `Many ${String(i).padStart(2, '0')}` });
    expect((await lookupRecords(api, u1, 'account', { q: 'Many' })).items).toHaveLength(LOOKUP_LIMIT);
  });

  it('narrows to the records under a parent reference, and refuses a wrong query', async () => {
    const { api } = await engineFixture();
    const a = await api.create(u1, 'account', { name: 'A' }), b = await api.create(u1, 'account', { name: 'B' });
    await api.create(u1, 'contact', { account: a.id, surname: 'Kim' });
    await api.create(u1, 'contact', { account: b.id, surname: 'Kang' });
    expect((await lookupRecords(api, u1, 'contact', { q: 'K', 'ref.account': a.id })).items.map(h => h.name)).toEqual(['Kim']);
    for (const bad of [{ 'ref.surname': 'x' }, { 'ref.account': 'x' }, { 'ref.account': a.id, 'ref.owner_name': 'u1' }, { search: 'x' }])
      await expect(lookupRecords(api, u1, 'contact', bad)).rejects.toMatchObject({ status: 400, code: 'BAD_FILTER' });
    await expect(lookupRecords(api, u1, 'contact', { q: 'x'.repeat(101) })).rejects.toMatchObject({ status: 400, code: 'BAD_SEARCH' });
    await expect(lookupRecords(api, u1, 'nope', {})).rejects.toMatchObject({ status: 404 });
  });

  it('an object without a title field has no lookup and no names', async () => {
    const { api } = await engineFixture(editJson(readMetadata(), 'metadata/objects/account/object.json', d => { delete d.titleField; }));
    await expect(lookupRecords(api, u1, 'account', {})).rejects.toMatchObject({ status: 400, code: 'NO_TITLE_FIELD' });
    const acc = await api.create(u1, 'account', { name: 'A' });
    const c = await api.create(u1, 'contact', { account: acc.id, surname: 'Kim' });
    expect((await api.get(u1, 'contact', c.id)).labels).toBeUndefined();
  });

  it('a read and a list carry the names of the records they point at; a record the caller cannot read has none', async () => {
    const { api, db } = await engineFixture();
    const mine = await api.create(u1, 'account', { name: 'Mine' }), theirs = await api.create(u2, 'account', { name: 'Theirs' });
    const c1 = await api.create(u1, 'contact', { account: mine.id, surname: 'Kim' });
    const c2 = await api.create(u2, 'contact', { account: theirs.id, surname: 'Lee' });
    expect((await api.get(u1, 'contact', c1.id)).labels).toEqual({ account: { [mine.id]: 'Mine' } });
    expect((await api.get(u2, 'contact', c2.id)).labels).toEqual({ account: { [theirs.id]: 'Theirs' } });
    const page = await api.list(u1, 'contact', {});
    expect(page.labels).toEqual({ account: { [mine.id]: 'Mine' } });
    // A contact of u1's account handed to u2: u2 reads the contact but not the account, so its name is null.
    const cross = await api.create(u1, 'contact', { account: mine.id, surname: 'Park' });
    db.raw.prepare('UPDATE crm_obj_contact SET f_owner_name = ? WHERE id = ?').run('u2', Number(cross.id));
    expect((await api.get(u2, 'contact', cross.id)).labels).toEqual({ account: { [mine.id]: null } });
  });
});
