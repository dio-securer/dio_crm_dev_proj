// Engine action steps (F3-6): inputs and steps in actions.json, checked against objects, fields, inputs and earlier steps.
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../../packages/contracts/dist/metadata');

const root = path.resolve(__dirname, '..', '..');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name))
  : [{ path: path.relative(root, path.join(dir, e.name)).split(path.sep).join('/'), content: fs.readFileSync(path.join(dir, e.name), 'utf8') }]);
const base = () => m.bundleFromFiles(walk(path.join(root, 'metadata'))).bundle;

const convert = (edit = a => a) => edit({
  key: 'convert', labelKey: 'lead.label', featureKey: 'lead_conversion', permission: 'lead.convert', condition: { field: 'status', op: 'ne', value: 'CONVERTED' }, confirmKey: 'lead.label', enabled: true,
  inputs: [{ key: 'existing_account', labelKey: 'lead.label', type: 'reference', referenceObject: 'account', required: false }],
  steps: [
    { kind: 'create', key: 'account', object: 'account', onlyIfEmpty: 'existing_account', values: { name: { from: 'self', field: 'hospital_name' } } },
    { kind: 'create', key: 'contact', object: 'contact', values: { account: { from: 'input', input: 'existing_account', otherwise: { from: 'step', step: 'account' } } } },
    { kind: 'update-self', key: 'done', values: { status: { from: 'value', value: 'CONVERTED' }, converted_contact: { from: 'step', step: 'contact' } } },
  ],
});
function withAction(action) {
  const b = base();
  // Other objects' actions (F16 contract, opportunity) keep their features; only the lead conversion switch is fixed here.
  b.features = { items: [...(b.features?.items ?? []).filter(f => f.key !== 'lead_conversion'), { key: 'lead_conversion', enabled: true }] };
  const lead = b.objects.find(o => o.object.key === 'lead');
  lead.actions = { entity: 'lead', actions: [action] };
  // The lead workflow (F4-3) names the repository's lead actions; these tests are about one action alone.
  delete lead.workflow;
  // The lead approval (F5-3) names them too (B01/R07); it is tested in approval.test.cjs.
  delete lead.approval;
  return b;
}
const issues = b => m.validateBundle(b).filter(i => i.severity === 'error').map(i => `${i.code} ${i.path.replace('objects[lead]/actions/actions[convert]/', '')}`);

test('a conversion action with inputs and steps is clean', () => {
  assert.deepEqual(issues(withAction(convert())), []);
});

test('A01 unknown input, A02 a later or unknown step, A03 a wrong reference, A04 a system field', () => {
  assert.deepEqual(issues(withAction(convert(a => { a.steps[0].onlyIfEmpty = 'nope'; return a; }))), ['A01_ACTION_UNKNOWN_INPUT steps[account]/onlyIfEmpty']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[1].values.account = { from: 'step', step: 'later' }; return a; }))), ['A02_ACTION_UNKNOWN_STEP steps[contact]/values/account/step']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[2].values.converted_account = { from: 'step', step: 'contact' }; return a; }))), ['A03_ACTION_VALUE_TYPE steps[done]/values/converted_account']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[2].values.phone = { from: 'step', step: 'account' }; return a; }))), ['A03_ACTION_VALUE_TYPE steps[done]/values/phone']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[2].values.converted_opportunity = { from: 'record' }; return a; }))), ['A03_ACTION_VALUE_TYPE steps[done]/values/converted_opportunity']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[2].values.updated_at = { from: 'value', value: 'x' }; return a; }))), ['A04_ACTION_SYSTEM_FIELD steps[done]/values/updated_at']);
});

test('F11-1: skipIf names a true/false input (A01, A05); within names another reference the field points at (A06)', () => {
  const contact = { key: 'existing_contact', labelKey: 'lead.label', type: 'reference', referenceObject: 'contact', required: false, within: { input: 'existing_account', field: 'account' } };
  const skip = { key: 'skip', labelKey: 'lead.label', type: 'boolean', required: false };
  const ok = a => { a.inputs.push(contact, skip); a.steps[1].onlyIfEmpty = 'existing_contact'; a.steps[0].skipIf = 'skip'; return a; };
  assert.deepEqual(issues(withAction(convert(ok))), []);
  assert.deepEqual(issues(withAction(convert(a => { ok(a); a.steps[0].skipIf = 'nope'; return a; }))), ['A01_ACTION_UNKNOWN_INPUT steps[account]/skipIf']);
  assert.deepEqual(issues(withAction(convert(a => { ok(a); a.steps[0].skipIf = 'existing_account'; return a; }))), ['A05_ACTION_SKIP_INPUT steps[account]/skipIf']);
  for (const within of [{ input: 'nope', field: 'account' }, { input: 'skip', field: 'account' }, { input: 'existing_contact', field: 'account' }, { input: 'existing_account', field: 'phone' }, { input: 'existing_account', field: 'owner' }])
    assert.deepEqual(issues(withAction(convert(a => { ok(a); a.inputs[1].within = within; return a; }))), ['A06_ACTION_WITHIN inputs[existing_contact]/within'], JSON.stringify(within));
  const typed = withAction(convert(a => { ok(a); a.inputs[1].within.extra = 1; return a; }));
  assert.ok(!m.metadataBundleSchema.safeParse(typed).success);
  for (const type of ['date', 'datetime', 'boolean']) assert.deepEqual(issues(withAction(convert(a => { a.inputs.push({ key: 'x', labelKey: 'lead.label', type, required: false }); return a; }))), [], type);
});

test('unknown objects and fields are R01 / R02; the permission must be in the admin catalog', () => {
  assert.deepEqual(issues(withAction(convert(a => { a.steps[0].object = 'nope'; return a; }))), ['R01_UNKNOWN_ENTITY steps[account]/object']);
  assert.deepEqual(issues(withAction(convert(a => { a.steps[0].values.nope = { from: 'value', value: 1 }; return a; }))), ['R02_UNKNOWN_FIELD steps[account]/values/nope']);
  assert.deepEqual(issues(withAction(convert(a => { a.permission = 'lead.explode'; return a; }))), ['R07_UNKNOWN_PERMISSION permission']);
});

test('schema: step kinds are closed and an action keeps the admin fields', () => {
  const bad = withAction(convert(a => { a.steps[0].kind = 'delete'; return a; }));
  assert.ok(!m.metadataBundleSchema.safeParse(bad).success);
  const plain = withAction(convert(a => { delete a.inputs; delete a.steps; return a; }));
  assert.deepEqual(issues(plain), []);
});

test('enum inputs (F10-6): a code group that exists, and only on an enum input (R05)', () => {
  const withInput = input => withAction(convert(a => { a.inputs.push({ key: 'why', labelKey: 'lead.label', required: true, ...input }); return a; }));
  assert.deepEqual(issues(withInput({ type: 'enum', codeGroup: 'lead_exclusion_reason' })), []);
  assert.deepEqual(issues(withInput({ type: 'enum', codeGroup: 'nope' })), ['R05_UNKNOWN_CODE_GROUP inputs[why]/codeGroup']);
  assert.deepEqual(issues(withInput({ type: 'enum' })), ['R05_UNKNOWN_CODE_GROUP inputs[why]/codeGroup']);
  assert.deepEqual(issues(withInput({ type: 'text', codeGroup: 'lead_exclusion_reason' })), ['R05_UNKNOWN_CODE_GROUP inputs[why]/codeGroup']);
});
