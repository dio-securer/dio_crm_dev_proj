// Turning a text field into a choice (F10-3): only text to enum, with new choices or an existing group, and only when every
// stored value is a code (the server gives the values); otherwise the values that do not fit are listed with their counts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FieldAdmin, FieldEditError, MetadataVersions, loadRuntimeModel, memoryVersionStore } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'], companyId: -1 };
const L = (ko, en) => ({ 'ko-KR': ko, 'en-US': en });
const TYPES = [{ code: 'DENTIST', labels: L('d', 'Dentist') }, { code: 'MANAGER', labels: L('m', 'Manager') }];
async function setup(stored) {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  const asked = [];
  const values = stored && (async (actor, object, field) => { asked.push([actor.companyId, object, field]); return stored; });
  return { versions, admin: new FieldAdmin(versions, values), asked };
}
const stage = async (s, changes) => s.admin.stage('lead', { changes, baseVersionId: (await s.versions.published()).id }, ADMIN);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof FieldEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}${r.detail ? ` ${r.detail}` : ''}`); } assert.fail('not refused'); };

test('text to enum with new choices: a code group, the field an enum, no compare error; values checked in the company', async () => {
  const s = await setup([{ value: 'DENTIST', count: 3 }, { value: null, count: 9 }, { value: '', count: 1 }]);
  const { id } = await stage(s, [{ op: 'type', key: 'keyman_school', to: 'enum', options: TYPES }]);
  assert.deepEqual(s.asked, [[-1, 'lead', 'keyman_school']]);
  await s.versions.publish(id, 'ad');
  const model = loadRuntimeModel((await s.versions.published()).files).model;
  const f = model.field('lead', 'keyman_school');
  assert.equal(f.type, 'enum');
  assert.equal(f.enumCodeGroup, 'lead_keyman_school');
  assert.equal(f.maxLength, undefined);
  assert.deepEqual(model.codeValues('lead_keyman_school').map(v => v.code), ['DENTIST', 'MANAGER']);
});

test('stored values that are not codes refuse the change, each with its count (at most 20)', async () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ value: `X${i}`, count: i + 1 }));
  const s = await setup([{ value: 'DENTIST', count: 3 }, { value: 'chief', count: 2 }, ...many]);
  const list = await reasons(stage(s, [{ op: 'type', key: 'keyman_school', to: 'enum', options: TYPES }]));
  assert.equal(list.length, 20);
  assert.equal(list[0], 'TYPE_CHANGE_DATA keyman_school chief:2');
});

test('without the database the change is refused; other type changes and bad forms are refused', async () => {
  assert.deepEqual(await reasons(stage(await setup(), [{ op: 'type', key: 'keyman_school', to: 'enum', options: TYPES }])), ['TYPE_CHANGE_DATA keyman_school']);
  const s = await setup([]);
  assert.deepEqual(await reasons(stage(s, [{ op: 'type', key: 'status', to: 'enum', options: TYPES }])), ['TYPE_CHANGE changes[#0] status']);
  assert.deepEqual(await reasons(stage(s, [{ op: 'type', key: 'keyman_school', to: 'integer' }])), ['TYPE_CHANGE changes[#0] keyman_school']);
  assert.deepEqual(await reasons(stage(s, [{ op: 'type', key: 'keyman_school', to: 'enum' }])), ['TYPE_CHANGE changes[#0] keyman_school']);
  assert.deepEqual(await reasons(stage(s, [{ op: 'type', key: 'keyman_school', to: 'enum', group: 'nope' }])), ['TYPE_CHANGE changes[#0]/group nope']);
  assert.deepEqual(await reasons(stage(s, [{ op: 'type', key: 'keyman_school', to: 'enum', options: [] }])), ['OPTIONS_EMPTY changes[#0]/options']);
});

test('text to enum on an existing group (the contact majors)', async () => {
  const s = await setup([{ value: 'V01', count: 1 }]);
  const { id } = await stage(s, [{ op: 'type', key: 'keyman_major', to: 'enum', group: 'contact_major' }]);
  await s.versions.publish(id, 'ad');
  const model = loadRuntimeModel((await s.versions.published()).files).model;
  assert.equal(model.field('lead', 'keyman_major').enumCodeGroup, 'contact_major');
});
