// The user picker (F10-3): the search answers the company's users (text cut to 50 characters, 20 at most); a `format: user`
// value is written only when it names an active user of the company (USER_NOT_FOUND otherwise, on create and on update).
// SQLite fake and a stub people source. SYNTHETIC.
import type { PeopleSource } from '../../database/crm-people';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { MAX_USERS, searchUsers } from './engine-user-check';

const FIELDS = 'metadata/objects/lead/fields.json';
const GUID = '6F9619FF-8B86-D011-B42D-00C04FC964FF';
const helper = { aliases: [], key: 'helper', labelKey: 'lead.field.phone', required: false, system: false, type: 'text', format: 'user' };
const asked: unknown[][] = [];
const people: PeopleSource = {
  names: async () => new Map(),
  search: async (company, text, limit) => { asked.push([company, text, limit]); return [{ id: GUID, name: 'Kim', unit: 'Seoul' }]; },
  active: async (company, ids) => new Set(company === 1 ? ids.map(i => i.toUpperCase()).filter(i => i === GUID) : []),
};

describe('engine API: users (F10-3)', () => {
  it('search: the caller\'s company, the text trimmed and cut, at most 20', async () => {
    expect(await searchUsers(people, 1, `  ${'k'.repeat(80)} `)).toEqual({ items: [{ id: GUID, name: 'Kim', unit: 'Seoul' }] });
    expect(asked.pop()).toEqual([1, 'k'.repeat(50), MAX_USERS]);
    await searchUsers(people, 7, ['x']);
    expect(asked.pop()).toEqual([7, '', MAX_USERS]);
    await expect(searchUsers({ names: async () => new Map() }, 1, 'k')).rejects.toMatchObject({ status: 503, code: 'USERS_UNAVAILABLE' });
  });

  it('a user field takes only an active user of the company, on create and on update', async () => {
    const f = await engineFixture(editJson(readMetadata(), FIELDS, d => { d.fields.push(helper); }), undefined, people);
    const api = f.api as any, me = caller('u1');
    await expect(api.create(me, 'lead', { hospital_name: 'H', helper: 'somebody' })).rejects.toMatchObject({ status: 400, errors: [{ code: 'USER_NOT_FOUND', field: 'helper' }] });
    const made = await api.create(me, 'lead', { hospital_name: 'H', helper: GUID.toLowerCase() });
    expect(made.values.helper).toBe(GUID.toLowerCase());
    await expect(api.update(me, 'lead', made.id, { helper: 'nobody' })).rejects.toMatchObject({ errors: [{ code: 'USER_NOT_FOUND', field: 'helper' }] });
    expect((await api.update(me, 'lead', made.id, { helper: null })).values.helper).toBeNull();
    const other = await engineFixture(editJson(readMetadata(), FIELDS, d => { d.fields.push(helper); }), undefined, people);
    await expect((other.api as any).create(caller('u1', 2), 'lead', { hospital_name: 'H', helper: GUID })).rejects.toMatchObject({ errors: [{ code: 'USER_NOT_FOUND' }] });
  });
});
