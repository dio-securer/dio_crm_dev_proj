// Moving old leads (F9-2): the column map against the real metadata, old row -> engine values, the import check (any
// workflow state, inactive codes, required fields, no screen or rule locks), the outcome of a row and the report.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LEAD_MIGRATION_MAP, changedValues, decideRow, fingerprintOf, importCheck, loadRuntimeModel, mapRow, migrationClean, migrationReport } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const model = loadRuntimeModel(readMetadata()).model;
// Old rows keep region names as text in Korean; the names come from the region terms, not from this file.
const KO = key => model.term(key, 'ko-KR');
const OWNERS = new Map([['7', 'b6f1c0de-0000-4000-8000-000000000007']]);
const owners = id => OWNERS.get(id);
const ROW = {
  lead_id: 11, public_id: 'A1', company_id: -1, owner_user_id: 7, status: 'KEYMAN_MEETING', lead_source: 'HIRA', hospital_name: ' Alpha Clinic ',
  phone: '02-000-0000', address: 'Somewhere 1', sido: 'Seoul', sigungu: KO('region.sigungu.11680'), eupmyeondong: 'Yeoksam', latitude: 37.5, longitude: 127.0,
  provider_no: '123', encrypted_provider_no: 'x', open_date: new Date('2019-03-04T00:00:00Z'), business_no: '123-45-67891', keyman_name: 'Kim',
  keyman_type: 'doctor', keyman_mobile: '010-1234-5678', keyman_email: 'k@example.com', school: 'S', cohort: '10', major: 'M', main_system: 'DIO', sub_system: '',
  contact_exclude_reason: null, hira_sync_exclude_yn: 1, converted_at: null, deleted_yn: 0,
};

test('the lead map names engine lead fields that exist, are not system fields and are not filled twice', () => {
  const fields = new Set(model.object('lead').object.fields.filter(f => !f.system).map(f => f.key));
  const targets = LEAD_MIGRATION_MAP.columns.map(c => c.field);
  assert.deepEqual(targets.filter(t => !fields.has(t)), []);
  assert.equal(new Set(targets).size, targets.length);
  assert.ok(LEAD_MIGRATION_MAP.left.some(l => l.source === 'provider_no'));
});

test('an old row becomes engine values: trimmed text, renamed columns, bit, date, owner public id; left columns are not moved', () => {
  const { values, notes } = mapRow(LEAD_MIGRATION_MAP, ROW, owners, model);
  assert.deepEqual(notes, ['CODE_UNMATCHED main_system']);
  assert.equal(values.hospital_name, 'Alpha Clinic');
  assert.equal(values.keyman_surname, 'Kim');
  assert.equal(values.keyman_class_year, '10');
  assert.equal(values.hira_sync_exclude_yn, true);
  assert.equal(values.open_date, '2019-03-04');
  assert.equal(values.owner_name, OWNERS.get('7'));
  assert.equal(values.sub_system, null);
  assert.deepEqual([values.sido, values.sigungu, values.keyman_type, values.main_system, values.system_note], ['11', '11680', 'DOCTOR', null, 'main_system: DIO']);
  assert.equal(values.exclusion_reason, null);
  for (const k of ['latitude', 'provider_no', 'encrypted_provider_no', 'public_id', 'lead_id']) assert.equal(k in values, false, k);
  const checked = importCheck(model, 'lead', values);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.values.status, 'KEYMAN_MEETING');
});

test('notes: an unknown owner is left empty; a converted lead has its links dropped', () => {
  const { values, notes } = mapRow(LEAD_MIGRATION_MAP, { ...ROW, owner_user_id: 99, status: 'CONVERTED', main_system: 'V01' }, owners, model);
  assert.deepEqual(notes, ['OWNER_UNKNOWN', 'CONVERTED_LINK_DROPPED']);
  assert.equal(values.owner_name, null);
  assert.equal(importCheck(model, 'lead', values).ok, true);
});

test('refusals: unknown state or code, too long, missing required value, bad date, bad flag, unknown or reference field', () => {
  const bad = { ...ROW, status: 'LOST', lead_source: 'FAX', hospital_name: '  ', open_date: '2019-02-30', hira_sync_exclude_yn: 'Y' };
  const r = importCheck(model, 'lead', mapRow(LEAD_MIGRATION_MAP, bad, owners, model).values);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map(e => `${e.code} ${e.field}`).sort(),
    ['BAD_VALUE hira_sync_exclude_yn', 'BAD_VALUE open_date', 'REQUIRED hospital_name', 'UNKNOWN_CODE lead_source', 'UNKNOWN_CODE status']);
  const long = importCheck(model, 'lead', { hospital_name: 'x', status: 'NEW', eupmyeondong: 'y'.repeat(81) });
  assert.deepEqual(long.errors, [{ code: 'TOO_LONG', field: 'eupmyeondong' }]);
  const odd = importCheck(model, 'lead', { hospital_name: 'x', status: 'NEW', nope: 1, converted_account: '3', updated_at: '2020-01-01T00:00:00Z' });
  assert.deepEqual(odd.errors.map(e => e.field), ['nope', 'converted_account', 'updated_at']);
});

test('old choice text: a code or a label in any language becomes the code; a linked choice looks under the value above; the rest goes to a note field', () => {
  const map = r => mapRow(LEAD_MIGRATION_MAP, { ...ROW, ...r }, owners, model);
  // The same district name under two provinces: the province decides.
  assert.equal(map({ sido: '26', sigungu: KO('region.sigungu.11140') }).values.sigungu, '26110');
  assert.equal(map({ sido: 'seoul', sigungu: KO('region.sigungu.11140') }).values.sigungu, '11140');
  const none = map({ sido: 'Atlantis', sigungu: KO('region.sigungu.11140') });
  assert.deepEqual([none.values.sido, none.values.sigungu], [null, null]);
  assert.deepEqual(none.notes, ['CODE_UNMATCHED sido', 'CODE_UNMATCHED sigungu', 'CODE_UNMATCHED main_system']);
  const odd = map({ keyman_type: 'Director', main_system: 'X1', sub_system: 'X2', contact_exclude_reason: 'Closed down' });
  assert.deepEqual([odd.values.keyman_type, odd.values.keyman_note], [null, 'keyman_type: Director']);
  assert.deepEqual([odd.values.main_system, odd.values.sub_system, odd.values.system_note], [null, null, 'main_system: X1\nsub_system: X2']);
  assert.deepEqual([odd.values.exclusion_reason, odd.values.exclusion_detail], ['OTHER', 'Closed down']);
  assert.equal(importCheck(model, 'lead', odd.values).ok, true);
  // Without the model the text is left as it is, and the import check refuses it.
  assert.equal(mapRow(LEAD_MIGRATION_MAP, ROW, owners).values.keyman_type, 'doctor');
});

test('a converted lead keeps its locked fields (no screen or rule lock on import); every workflow state is accepted', () => {
  for (const status of ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED']) {
    const r = importCheck(model, 'lead', { hospital_name: 'x', status });
    assert.equal(r.ok, true, status);
  }
});

test('the row outcome: deleted, refused, new, same, update, edited in the engine, record gone', () => {
  const hash = 'h1', link = { hash: 'h0', migratedAt: '2026-12-01T10:00:00.000Z' };
  assert.equal(decideRow({ deleted: true, refused: true, hash }), 'DELETED');
  assert.equal(decideRow({ deleted: false, refused: true, hash }), 'REFUSED');
  assert.equal(decideRow({ deleted: false, refused: false, hash }), 'NEW');
  assert.equal(decideRow({ deleted: false, refused: false, hash: 'h0', link, recordUpdatedAt: '2026-12-02T00:00:00Z' }), 'SAME');
  assert.equal(decideRow({ deleted: false, refused: false, hash, link, recordUpdatedAt: link.migratedAt }), 'UPDATE');
  assert.equal(decideRow({ deleted: false, refused: false, hash, link, recordUpdatedAt: '2026-12-01T10:00:00.001Z' }), 'CONFLICT_EDITED');
  assert.equal(decideRow({ deleted: false, refused: false, hash, link }), 'CONFLICT_MISSING');
});

test('fingerprint ignores key order; changed values are only the ones that differ', () => {
  assert.equal(fingerprintOf({ a: 1, b: null }), fingerprintOf({ b: null, a: 1 }));
  assert.notEqual(fingerprintOf({ a: 1 }), fingerprintOf({ a: 2 }));
  assert.deepEqual(changedValues({ a: 1, b: 'x', c: null }, { a: 1, b: 'y' }), { b: 'x' });
});

test('the report counts outcomes, refusals and notes, and shows examples without SAME and NEW rows', () => {
  const rows = [
    { sourceId: 'A', outcome: 'NEW', notes: ['OWNER_UNKNOWN'] }, { sourceId: 'B', outcome: 'SAME' },
    { sourceId: 'C', name: 'Gamma', outcome: 'REFUSED', errors: [{ code: 'UNKNOWN_CODE', field: 'status' }] },
    { sourceId: 'D', outcome: 'REFUSED', errors: [{ code: 'UNKNOWN_CODE', field: 'status' }, { code: 'REQUIRED', field: 'hospital_name' }] },
    { sourceId: 'E', outcome: 'DELETED' },
  ];
  const r = migrationReport(LEAD_MIGRATION_MAP, { company: -1, apply: false, runId: 'r1' }, rows, 1);
  assert.equal(r.rows, 5);
  assert.deepEqual([r.counts.NEW, r.counts.SAME, r.counts.REFUSED, r.counts.DELETED, r.counts.UPDATE], [1, 1, 2, 1, 0]);
  assert.deepEqual(r.refusals, { 'UNKNOWN_CODE status': 2, 'REQUIRED hospital_name': 1 });
  assert.deepEqual(r.notes, { OWNER_UNKNOWN: 1 });
  assert.deepEqual(r.examples.map(e => e.sourceId), ['C', 'E']);
  assert.equal(migrationClean(r), false);
  assert.equal(migrationClean(migrationReport(LEAD_MIGRATION_MAP, { company: -1, apply: true, runId: 'r2' }, rows.slice(0, 2))), true);
});
