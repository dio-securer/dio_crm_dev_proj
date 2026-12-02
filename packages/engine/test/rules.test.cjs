// F7-1: admin rules. The shared case table (rule-cases.json, also run by engine-ui), the engine's own load checks (tighten
// only, E01-E04), refused writes (read-only on the values before, required on the values after), actions turned off, and
// the rules in the UI model (aliases resolved, rules on unreadable fields left out).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conditionHolds, ruleEffects, ruleWriteRefusals, actionOffBy, rulesOf, loadRuntimeModel, buildUiModel, restrictUiModel } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');
const cases = require('./rule-cases.json');

const RULES = 'metadata/objects/lead/rules.json';
/** A case rule (screen shape: target + effect) as rules.json writes it. */
const contractRule = r => ({ id: r.id, trigger: r.trigger, condition: r.condition, errorKey: `x.${r.id}`,
  effects: r.effects.map(e => ({ target: e.target, ...({ hidden: { visible: false }, required: { required: true }, readOnly: { readOnly: true }, actionOff: { actionEnabled: false } })[e.effect] })) });
const withRules = (edit) => editJson(readMetadata(), RULES, edit);
const codes = files => loadRuntimeModel(files).issues.filter(i => i.severity === 'error').map(i => i.code);

test('shared cases: every condition', () => {
  for (const c of cases.conditions) assert.equal(conditionHolds(c.condition, c.values), c.holds, c.name);
});

test('shared cases: every effect merge', () => {
  for (const c of cases.effects) assert.deepEqual(ruleEffects(c.rules.map(contractRule), c.triggers, c.values), c.expect, c.name);
});

test('the repository rules load; the lead has its two sample rules', () => {
  const { model } = loadRuntimeModel(readMetadata());
  assert.deepEqual(rulesOf(model, 'lead').map(r => r.id), ['converted_lock', 'keyman_name']);
  assert.deepEqual(rulesOf(model, 'account'), []);
});

test('load checks: loosening, hiding a required field, a system field, a non-engine action', () => {
  const add = rule => withRules(d => { d.rules.push({ id: 'x', trigger: 'DISPLAY', condition: { op: 'isEmpty', field: 'phone' }, errorKey: 'lead.rule.keyman_name', ...rule }); });
  for (const loose of [{ visible: true }, { required: false }, { readOnly: false }]) assert.deepEqual(codes(add({ effects: [{ target: 'phone', ...loose }] })), ['E01_RULE_LOOSENS'], JSON.stringify(loose));
  assert.deepEqual(codes(add({ effects: [{ target: 'convert', actionEnabled: true }] })), ['E01_RULE_LOOSENS']);
  assert.deepEqual(codes(add({ effects: [{ target: 'hospital_name', visible: false }] })), ['E02_RULE_HIDES_REQUIRED']);
  assert.deepEqual(codes(add({ effects: [{ target: 'updated_at', readOnly: true }] })), ['E03_RULE_SYSTEM_FIELD']);
  const noSteps = editJson(add({ trigger: 'ACTION', effects: [{ target: 'convert', actionEnabled: false }] }), 'metadata/objects/lead/actions/01.json', d => { d.actions.find(a => a.key === 'convert').enabled = false; });
  assert.ok(codes(noSteps).includes('E04_RULE_ENGINE_ACTION'));
  assert.deepEqual(codes(add({ effects: [{ target: 'phone', visible: false }, { target: 'phone', required: true }] })), []);
});

test('writes: read-only on the values before, required on the values after; SAVE rules too, ACTION rules not', () => {
  const rules = rulesOf(loadRuntimeModel(readMetadata()).model, 'lead');
  const converted = { status: 'CONVERTED', hospital_name: 'H', phone: '1', keyman_surname: 'Kim' };
  assert.deepEqual(ruleWriteRefusals(rules, converted, { ...converted, phone: '2' }, ['phone']),
    [{ rule: 'converted_lock', messageKey: 'lead.rule.converted_lock', field: 'phone', effect: 'readOnly' }]);
  assert.deepEqual(ruleWriteRefusals(rules, converted, { ...converted, sido: 'S' }, ['sido']), []);
  // Leaving the converted state does not unlock in the same save; reaching it does not lock the fields of that save.
  assert.equal(ruleWriteRefusals(rules, converted, { ...converted, status: 'NEW', phone: '2' }, ['status', 'phone']).length, 1);
  // F10-6 (decision 2): from the key person meeting on, the surname is required; here it is the only refusal.
  assert.deepEqual(ruleWriteRefusals(rules, { status: 'NEW' }, { status: 'CONVERTED', phone: '2' }, ['status', 'phone']),
    [{ rule: 'keyman_name', messageKey: 'lead.rule.keyman_name', field: 'keyman_surname', effect: 'required' }]);
  assert.deepEqual(ruleWriteRefusals(rules, { status: 'NEW' }, { status: 'CONVERTED', phone: '2', keyman_surname: 'Kim' }, ['status', 'phone']), []);
  assert.equal(ruleWriteRefusals(rules, { status: 'FIRST_VISIT' }, { status: 'KEYMAN_MEETING' }, ['status']).length, 1);
  assert.deepEqual(ruleWriteRefusals(rules, { status: 'NEW' }, { status: 'FIRST_VISIT' }, ['status']), []);
  assert.deepEqual(ruleWriteRefusals(rules, {}, { keyman_mobile: '010' }, ['keyman_mobile']),
    [{ rule: 'keyman_name', messageKey: 'lead.rule.keyman_name', field: 'keyman_surname', effect: 'required' }]);
  assert.deepEqual(ruleWriteRefusals(rules, {}, { keyman_surname: 'Kim', keyman_mobile: '010' }, ['keyman_surname', 'keyman_mobile']), []);
  assert.deepEqual(ruleWriteRefusals(rules, {}, { keyman_surname: 'Kim' }, ['keyman_surname']), []);
  const save = [{ id: 's', trigger: 'SAVE', condition: { op: 'eq', field: 'status', value: 'NEW' }, effects: [{ target: 'sido', required: true }], errorKey: 'k' },
    { id: 'a', trigger: 'ACTION', condition: { op: 'eq', field: 'status', value: 'NEW' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'k2' }];
  assert.deepEqual(ruleWriteRefusals(save, {}, { status: 'NEW' }, ['status']).map(r => r.rule), ['s']);
  assert.deepEqual(actionOffBy(save, 'convert', { status: 'NEW' }), [{ rule: 'a', messageKey: 'k2' }]);
  assert.deepEqual(actionOffBy(save, 'convert', { status: 'FIRST_VISIT' }), []);
  assert.deepEqual(actionOffBy(save, 'exclude', { status: 'NEW' }), []);
});

test('size comparisons now count in action conditions too (they were always false)', () => {
  assert.equal(conditionHolds({ op: 'gte', field: 'amount', value: 100 }, { amount: 100 }), true);
  assert.equal(conditionHolds({ op: 'lt', field: 'due', value: '2026-12-01' }, { due: '2026-11-30' }), true);
});

test('UI model: rules with field keys, effects by kind, the message in the locale; unreadable fields leave', () => {
  const files = withRules(d => { d.rules.push({ id: 'by_alias', trigger: 'SAVE', condition: { op: 'isEmpty', field: 'phone' }, effects: [{ target: 'sido', required: true }], errorKey: 'lead.rule.keyman_name' }); });
  const model = loadRuntimeModel(files).model;
  const ui = buildUiModel(model, 'lead', 'en-US');
  assert.deepEqual(ui.rules.find(r => r.id === 'converted_lock').effects.map(e => `${e.effect}:${e.target}`), ['readOnly:hospital_name', 'readOnly:business_no', 'readOnly:phone', 'readOnly:address']);
  assert.equal(ui.rules.find(r => r.id === 'keyman_name').message, "Enter the key person's surname from the key person meeting on, or when you enter their mobile.");
  const ko = JSON.parse(readMetadata().find(f => f.path === 'metadata/terms/ko-KR/lead.json').content);
  assert.equal(buildUiModel(model, 'lead', 'ko-KR').rules.find(r => r.id === 'converted_lock').message, ko['lead.rule.converted_lock']);
  const hidePhone = { sets: [{ objects: { lead: { read: true, create: true, edit: true } }, fields: { lead: { '*': { read: true, edit: true }, phone: { read: false, edit: false } } } }] };
  const narrowed = restrictUiModel(ui, hidePhone, model);
  assert.deepEqual(narrowed.rules.map(r => r.id), ['converted_lock', 'keyman_name']);
  assert.ok(!narrowed.rules.find(r => r.id === 'converted_lock').effects.some(e => e.target === 'phone'));
});
