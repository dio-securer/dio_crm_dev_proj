// Key fields per workflow state (F10-4): W10_STATE_DETAIL for a wrong entry, the screen model's stages (with the closing
// states and the guide translated), and key fields the actor cannot read left out.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, buildUiModel, restrictUiModel, fieldUses } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const WF = 'metadata/objects/lead/workflow.json';
const load = details => loadRuntimeModel(editJson(readMetadata(), WF, d => { d.stateDetails = details; }));
const codes = loaded => loaded.issues.filter(i => i.severity === 'error').map(i => `${i.code}:${i.path}`);

test('W10_STATE_DETAIL: a state outside the workflow, a state twice, an unknown or repeated field', () => {
  assert.deepEqual(codes(load([{ state: 'FIRST_VISIT', keyFields: ['hospital_name', 'phone'], guideKey: 'lead.field.phone' }])), []);
  assert.deepEqual(codes(load([{ state: 'NOPE', keyFields: [] }])), ['W10_STATE_DETAIL:objects[lead]/workflow/stateDetails[NOPE]/state']);
  assert.deepEqual(codes(load([{ state: 'NEW', keyFields: [] }, { state: 'NEW', keyFields: [] }])), ['W10_STATE_DETAIL:objects[lead]/workflow/stateDetails[NEW]/state']);
  assert.deepEqual(codes(load([{ state: 'NEW', keyFields: ['nope'] }])), ['W10_STATE_DETAIL:objects[lead]/workflow/stateDetails[NEW]/keyFields[#0]']);
  assert.deepEqual(codes(load([{ state: 'NEW', keyFields: ['phone', 'phone'] }])), ['W10_STATE_DETAIL:objects[lead]/workflow/stateDetails[NEW]/keyFields[#1]']);
  assert.ok(load([{ state: 'NEW', keyFields: [], guideKey: 'no.such.term' }]).issues.some(i => i.code === 'R04_MISSING_TRANSLATION'));
  assert.throws(() => { const r = load([{ state: 'NEW', keyFields: Array.from({ length: 9 }, (_, i) => `f${i}`) }]); if (!r.model) throw new Error(codes(r).join()); });
});

test('the screen model carries the stages, the closing states and the guide; unreadable key fields are left out', () => {
  const { model } = load([{ state: 'FIRST_VISIT', keyFields: ['hospital_name', 'phone'], guideKey: 'lead.field.phone' }]);
  const ui = buildUiModel(model, 'lead', 'en-US');
  assert.equal(ui.stages.field, 'status');
  assert.deepEqual(ui.stages.states, model.object('lead').workflow.states);
  assert.ok(ui.stages.ends.length > 0 && ui.stages.ends.every(s => !model.object('lead').workflow.transitions.some(t => t.from === s)));
  assert.deepEqual(ui.stages.details, [{ state: 'FIRST_VISIT', keyFields: ['hospital_name', 'phone'], guide: model.term('lead.field.phone', 'en-US') }]);
  const hidePhone = { sets: [{ objects: { lead: { read: true, create: true, edit: true } }, fields: { lead: { '*': { read: true, edit: true }, phone: { read: false, edit: false } } } }] };
  assert.deepEqual(restrictUiModel(ui, hidePhone, model).stages.details[0].keyFields, ['hospital_name']);
  const hideStatus = { sets: [{ objects: { lead: { read: true, create: true, edit: true } }, fields: { lead: { '*': { read: true, edit: true }, status: { read: false, edit: false } } } }] };
  assert.equal('stages' in restrictUiModel(ui, hideStatus, model), false);
});

test('a key field counts as used, so the field editor cannot hide it', () => {
  const { model } = load([{ state: 'FIRST_VISIT', keyFields: ['phone'] }]);
  assert.ok(fieldUses(model.bundle, 'lead').get('phone').includes('objects[lead]/workflow/stateDetails[FIRST_VISIT]/keyFields[#0]'));
});
