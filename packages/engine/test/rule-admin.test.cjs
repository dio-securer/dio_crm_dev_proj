// The rule editor's server side (F7-4): read, stage only rules.json and the rule messages (load checks first, tighten
// only), refusals with their reasons, STALE_BASE, and the changed files of a version.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MetadataVersions, RuleAdmin, RuleEditError, memoryVersionStore, VersionError } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const RULES = 'metadata/objects/lead/rules.json';
async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed');
  await versions.publish(v1, 'seed');
  return { versions, admin: new RuleAdmin(versions), v1 };
}
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const reasons = async p => { try { await p; } catch (e) { assert.ok(e instanceof RuleEditError, String(e)); return e.refusals.map(r => `${r.reason} ${r.path}`); } assert.fail('not refused'); };
const OFF = { id: 'needs_no', trigger: 'ACTION', condition: { op: 'isEmpty', field: 'business_no' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'lead.rule.needs_no' };
const MSG = { 'lead.rule.needs_no': { 'ko-KR': 'No number (ko)', 'en-US': 'No number' } };

test('read: published rules, fields with choices, engine actions, messages, base; admins only; unknown is 404', async () => {
  const { admin, v1 } = await setup();
  const m = await admin.read('lead', ADMIN, 'en-US');
  assert.deepEqual(m.rules.map(r => r.id), ['converted_lock', 'keyman_name']);
  assert.ok(m.fields.find(f => f.key === 'status').options.some(o => o.code === 'CONVERTED'));
  assert.equal(m.fields.find(f => f.key === 'updated_at').system, true);
  assert.ok(m.actions.some(a => a.key === 'convert'));
  assert.equal(m.messages['lead.rule.keyman_name']['en-US'], "Enter the key person's surname from the key person meeting on, or when you enter their mobile.");
  assert.equal(m.publishedVersionId, v1);
  assert.equal((await admin.read('account', ADMIN)).rules.length, 0);
  await rejects(admin.read('lead', { userId: 'x', permissions: ['config.publish.scope'] }), 'FORBIDDEN');
  await rejects(admin.read('nothing', ADMIN), 'NOT_FOUND');
});

test('stage: a new rule with its message in both languages; the version keeps its base; changed files', async () => {
  const { admin, versions, v1 } = await setup();
  const m = await admin.read('lead', ADMIN);
  const id = await admin.stage('lead', { rules: [...m.rules, OFF], messages: MSG, baseVersionId: v1, note: 't' }, ADMIN);
  const v = await versions.version(id);
  assert.equal(v.baseId, v1);
  assert.ok(JSON.parse(v.files.find(f => f.path === RULES).content).rules.some(r => r.id === 'needs_no'));
  const files = await admin.changedFiles('lead', id, ADMIN);
  assert.deepEqual(files.map(f => f.path), [RULES, 'metadata/terms/ko-KR/lead.json', 'metadata/terms/en-US/lead.json']);
  assert.equal(JSON.parse(files[2].content)['lead.rule.needs_no'], 'No number');
});

test('stage: no rules removes the file; changed files say so (content null)', async () => {
  const { admin, versions, v1 } = await setup();
  const id = await admin.stage('lead', { rules: [], baseVersionId: v1 }, ADMIN);
  assert.ok(!(await versions.version(id)).files.some(f => f.path === RULES));
  assert.deepEqual(await admin.changedFiles('lead', id, ADMIN), [{ path: RULES, content: null }]);
});

test('refusals: shape, message keys outside the namespace, missing or blank text, unused messages', async () => {
  const { admin, v1 } = await setup();
  assert.ok((await reasons(admin.stage('lead', { rules: [{ id: 'x' }], baseVersionId: v1 }, ADMIN)))[0].startsWith('SCHEMA'));
  assert.deepEqual(await reasons(admin.stage('lead', { rules: [OFF], baseVersionId: v1 }, ADMIN)), ['MESSAGE_MISSING rules[#0]/errorKey']);
  assert.deepEqual(await reasons(admin.stage('lead', { rules: [OFF], messages: { ...MSG, 'lead.field.phone': { 'ko-KR': 'a', 'en-US': 'b' } }, baseVersionId: v1 }, ADMIN)), ['MESSAGE_KEY messages/lead.field.phone']);
  assert.deepEqual(await reasons(admin.stage('lead', { rules: [OFF], messages: { 'lead.rule.needs_no': { 'ko-KR': ' ', 'en-US': 'b' } }, baseVersionId: v1 }, ADMIN)), ['MESSAGE_TEXT messages/lead.rule.needs_no/ko-KR']);
  assert.deepEqual(await reasons(admin.stage('lead', { rules: [], messages: MSG, baseVersionId: v1 }, ADMIN)), ['MESSAGE_UNUSED messages/lead.rule.needs_no']);
});

test('load checks: a loosening rule is INVALID_METADATA with E01; a stale base is STALE_BASE', async () => {
  const { admin, versions, v1 } = await setup();
  const loose = { ...OFF, effects: [{ target: 'convert', actionEnabled: true }] };
  await assert.rejects(admin.stage('lead', { rules: [loose], messages: MSG, baseVersionId: v1 }, ADMIN), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'E01_RULE_LOOSENS'));
  const unknown = { ...OFF, condition: { op: 'eq', field: 'nope', value: 'x' } };
  await assert.rejects(admin.stage('lead', { rules: [unknown], messages: MSG, baseVersionId: v1 }, ADMIN), e => e.code === 'INVALID_METADATA' && e.issues.some(i => i.code === 'R02_UNKNOWN_FIELD'));
  const v2 = await versions.stage((await versions.published()).files, 'other');
  await versions.publish(v2, 'other');
  await rejects(admin.stage('lead', { rules: [OFF], messages: MSG, baseVersionId: v1 }, ADMIN), 'STALE_BASE');
});
