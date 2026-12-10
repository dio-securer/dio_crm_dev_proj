// buildUiModel (F2-5): the published model of one object as the screens need it. Checked with the repository's lead
// settings in both languages and with a second object that refers to lead.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadRuntimeModel, buildUiModel, isUiLocale } = require('../dist');
const { readMetadata, editJson } = require('./metadata-files.cjs');

const term = (locale, file, key) => JSON.parse(readMetadata().find(f => f.path === `metadata/terms/${locale}/${file}.json`).content)[key];
const visit = [
  { path: 'metadata/objects/visit/object.json', content: JSON.stringify({ aliases: [], key: 'visit', labelKey: 'lead.tab.basic', pluralLabelKey: 'lead.tab.keyman' }) },
  { path: 'metadata/objects/visit/fields.json', content: JSON.stringify({ fields: [
    { aliases: [], key: 'lead_ref', labelKey: 'lead.label', required: true, system: false, type: 'reference', referenceObject: 'lead' },
    { aliases: [], key: 'old_ref', labelKey: 'lead.label', required: false, system: false, type: 'reference', referenceObject: 'lead', deprecated: { since: '2026-11' } },
    { aliases: [], key: 'self_ref', labelKey: 'lead.plural', required: false, system: false, type: 'reference', referenceObject: 'visit' },
  ] }) },
];
function load(files = readMetadata()) {
  const loaded = loadRuntimeModel(files);
  assert.deepEqual(loaded.issues.filter(i => i.severity === 'error'), []);
  return loaded.model;
}

test('lead in en-US: object, fields with options, screens and views in display order', () => {
  const ui = buildUiModel(load(), 'lead', 'en-US');
  assert.deepEqual(ui.object, { key: 'lead', label: 'Lead', pluralLabel: 'Leads' });
  assert.equal(ui.locale, 'en-US');
  const status = ui.fields.find(f => f.key === 'status');
  assert.deepEqual({ type: status.type, label: status.label, required: status.required, readOnly: status.readOnly }, { type: 'enum', label: 'Status', required: true, readOnly: false });
  assert.deepEqual(status.options[0], { code: 'NEW', label: 'New' });
  assert.ok(status.options.every(o => o.label && !o.label.startsWith('lead.')));
  assert.deepEqual(ui.fields.find(f => f.key === 'updated_at'), { key: 'updated_at', type: 'datetime', label: 'Updated at', required: false, system: true, readOnly: true, deprecated: false });
  const detail = ui.screens.find(s => s.key === 'detail'), create = ui.screens.find(s => s.key === 'create');
  assert.deepEqual([detail.create, create.create], [false, true]);
  // F10-6: four tabs (basics, hospital, HIRA, exclusion).
  assert.deepEqual(detail.tabs, [{ id: 'basic', label: 'Basics', order: 0 }, { id: 'hospital', label: 'Hospital', order: 1 }, { id: 'hira', label: 'HIRA', order: 2 }, { id: 'exclusion', label: 'Exclusion', order: 3 }]);
  assert.deepEqual(detail.sections.map(s => `${s.tabId}/${s.id}/${s.title}/${s.columns}`), ['basic/info/General/2', 'hospital/scale/Hospital size/2', 'hira/hira/HIRA information/2', 'exclusion/exclusion/Exclusion/2',
    'basic/region/Address/2', 'hospital/system/Systems in use/2', 'basic/keyman/Key person details/2', 'hospital/business/Business/2']);
  assert.deepEqual(create.fields.filter(f => f.sectionId === 'info').slice(0, 2).map(f => [f.key, f.label, f.required, f.order]), [['hospital_name', 'Hospital name', true, 0], ['status', 'Status', true, 1]]);
  assert.deepEqual(ui.listViews.map(v => [v.key, v.label, v.pageSize, v.sort]), [['hq_default', 'All leads', 25, [{ field: 'updated_at', direction: 'DESC' }]], ['excluded', 'Excluded leads', 25, [{ field: 'updated_at', direction: 'DESC' }]],
    // REQ-7: the HIRA prospects views.
    ['hira_new', 'New from HIRA', 25, [{ field: 'open_date', direction: 'DESC' }]], ['hira_unassigned', 'HIRA unassigned', 25, [{ field: 'updated_at', direction: 'DESC' }]],
    ['hira_check', 'HIRA to check', 25, [{ field: 'updated_at', direction: 'DESC' }]]]);
  assert.deepEqual(ui.listViews[1].columns, ['hospital_name', 'status', 'owner_name', 'exclusion_reason', 'updated_at']);
  assert.deepEqual(ui.related, [{ object: 'activity', field: 'lead', label: 'Activities', fieldLabel: 'Lead', view: 'related' }, { object: 'opportunity', field: 'source_lead', label: 'Opportunities', fieldLabel: 'Source lead' }]);
});

test('lead in ko-KR takes every label and fixed text from the ko-KR terms', () => {
  const ui = buildUiModel(load(), 'lead', 'ko-KR');
  assert.equal(ui.object.label, term('ko-KR', 'lead', 'lead.label'));
  assert.equal(ui.fields.find(f => f.key === 'hospital_name').label, term('ko-KR', 'lead', 'lead.field.hospital_name'));
  assert.equal(ui.fields.find(f => f.key === 'status').options[0].label, term('ko-KR', 'lead', 'lead.status.NEW'));
  assert.equal(ui.texts['engine.action.save'], term('ko-KR', 'engine', 'engine.action.save'));
  assert.notEqual(ui.texts['engine.action.save'], buildUiModel(load(), 'lead', 'en-US').texts['engine.action.save']);
  assert.ok(Object.keys(ui.texts).length > 20 && Object.keys(ui.texts).every(k => k.startsWith('engine.')));
});

test('it carries settings only: no rows, no access rules, nothing outside the object', () => {
  const ui = buildUiModel(load(), 'lead', 'en-US');
  assert.deepEqual(Object.keys(ui).sort(), ['actions', 'fields', 'listViews', 'locale', 'object', 'related', 'rules', 'screens', 'stages', 'texts']);
  // F10-4: `stages` is the workflow's states and key fields (settings), since lead's workflow is on.
  // F7: `rules` are the admin rules (rules.json, with their conditions); row access rules (access.json) never come.
  const { rules, ...rest } = ui;
  assert.doesNotMatch(JSON.stringify(rest), /ownerField|"rules"|"access"|"filter"|"steps"|"condition"/);
  assert.doesNotMatch(JSON.stringify(rules), /ownerField|"access"|"filter"|"steps"|"kind"/);
});

test('keys are canonical: an alias used by a screen, a view column or a sort becomes the field key', () => {
  let files = editJson(readMetadata(), 'metadata/objects/lead/fields.json', d => { const f = d.fields.find(x => x.key === 'phone'); f.key = 'phone_number'; f.aliases = ['phone']; });
  files = editJson(files, 'metadata/objects/lead/list-views.json', d => { d.views[0].sort = [{ field: 'phone', direction: 'ASC' }]; });
  const ui = buildUiModel(load(files), 'lead', 'en-US');
  assert.ok(ui.screens.every(s => s.fields.every(f => f.key !== 'phone')));
  assert.ok(ui.screens.find(s => s.key === 'create').fields.some(f => f.key === 'phone_number'));
  assert.ok(ui.listViews[0].columns.includes('phone_number') && !ui.listViews[0].columns.includes('phone'));
  assert.deepEqual(ui.listViews[0].sort, [{ field: 'phone_number', direction: 'ASC' }]);
});

test('a field that some screen shows read-only is read-only for the form, as the API refuses it', () => {
  const files = editJson(readMetadata(), 'metadata/objects/lead/screens/detail.json', d => { d.fields.fields.find(f => f.key === 'phone').readOnly = true; });
  const ui = buildUiModel(load(files), 'lead', 'en-US');
  assert.equal(ui.fields.find(f => f.key === 'phone').readOnly, true);
  assert.equal(ui.fields.find(f => f.key === 'sido').readOnly, false);
});

test('a system field is read-only whatever the screens say; an ordinary field no screen locks is not', () => {
  const ui = buildUiModel(load(), 'lead', 'en-US');
  const system = ui.fields.filter(f => f.system).map(f => f.key);
  assert.deepEqual(system, ['updated_at']);
  for (const f of ui.fields) if (f.system) assert.equal(f.readOnly, true, f.key);
  // Even on a screen that places it as writable, the system field stays read-only for the form.
  const files = editJson(readMetadata(), 'metadata/objects/lead/screens/detail.json', d => { for (const f of d.fields.fields) f.readOnly = false; });
  const open = buildUiModel(load(files), 'lead', 'en-US');
  assert.equal(open.fields.find(f => f.key === 'updated_at').readOnly, true);
  assert.equal(open.fields.find(f => f.key === 'hospital_name').readOnly, false);
});

test('an enum field offers only the active codes, in their order; the others stay out of the options', () => {
  const all = buildUiModel(load(), 'lead', 'en-US').fields.find(f => f.key === 'status').options.map(o => o.code);
  assert.ok(all.includes('FIRST_VISIT') && all.length > 2);
  const files = editJson(readMetadata(), 'metadata/codes/lead_status.json', d => { d.values.find(v => v.code === 'FIRST_VISIT').active = false; });
  const ui = buildUiModel(load(files), 'lead', 'en-US');
  const options = ui.fields.find(f => f.key === 'status').options;
  assert.deepEqual(options.map(o => o.code), all.filter(c => c !== 'FIRST_VISIT'));
  assert.ok(!JSON.stringify(options).includes('FIRST_VISIT'));
  assert.equal(options[0].label, term('en-US', 'lead', 'lead.status.NEW'));
});

test('related lists come from reference fields of other objects that point here (deprecated ones left out)', () => {
  const model = load([...readMetadata(), ...visit]);
  assert.deepEqual(buildUiModel(model, 'lead', 'en-US').related, [{ object: 'activity', field: 'lead', label: 'Activities', fieldLabel: 'Lead', view: 'related' }, { object: 'opportunity', field: 'source_lead', label: 'Opportunities', fieldLabel: 'Source lead' }, { object: 'visit', field: 'lead_ref', label: 'Key person', fieldLabel: 'Lead' }]);
  assert.deepEqual(buildUiModel(model, 'visit', 'en-US').related, [{ object: 'visit', field: 'self_ref', label: 'Key person', fieldLabel: 'Leads' }]);
  assert.equal(buildUiModel(model, 'visit', 'en-US').fields[0].referenceObject, 'lead');
  assert.deepEqual(buildUiModel(model, 'visit', 'en-US').listViews, []);
});

test('an unknown object or a language that is not a required one gives no model', () => {
  const model = load();
  assert.equal(buildUiModel(model, 'nope', 'en-US'), undefined);
  for (const locale of ['fr-FR', 'en', '', '__proto__']) assert.equal(buildUiModel(model, 'lead', locale), undefined);
  assert.deepEqual([isUiLocale('ko-KR'), isUiLocale('en-US'), isUiLocale('xx'), isUiLocale(undefined), isUiLocale(['ko-KR'])], [true, true, false, false, false]);
});

test('engine actions: label, confirmation and inputs only; narrowed to what the actor may run (F3-6)', () => {
  const { uiForActor } = require('../dist');
  const model = load();
  const ui = buildUiModel(model, 'lead', 'en-US');
  const convert = ui.actions.filter(a => a.permission === 'lead.convert');
  assert.deepEqual(convert.map(a => [a.key, a.label, a.permission, a.inputs.map(i => i.key)]), [['convert', 'Convert', 'lead.convert', ['existing_account', 'existing_contact', 'opportunity_name', 'opportunity_stage', 'close_date', 'skip_opportunity']]]);
  // F11-1: the existing contact must lie under the chosen account.
  assert.deepEqual(convert[0].inputs.find(i => i.key === 'existing_contact').within, { input: 'existing_account', field: 'account' });
  // The lead workflow actions (F4-3) sit next to it, each behind its own permission.
  assert.deepEqual(ui.actions.filter(a => a.permission !== 'lead.convert').map(a => a.permission).sort(), ['lead.status.change', 'lead.status.change', 'lead.status.change', 'lead.status.change', 'lead.status.revert', 'lead.status.revert', 'lead.status.revert']);
  assert.deepEqual(uiForActor(ui, { userId: 'u', permissions: [] }, model).actions, []);
  assert.equal(uiForActor(ui, { userId: 'u', permissions: ['lead.convert'] }, model).actions.length, 1);
  assert.deepEqual(uiForActor(ui, { userId: 'u', permissions: ['lead.convert'], grants: { sets: [{ key: 's', objects: { lead: { read: true } }, fields: { lead: { '*': { read: true } } } }] } }, model).actions, []);
  const granted = { sets: [{ key: 's', objects: { lead: { read: true } }, fields: { lead: { '*': { read: true } } }, actions: { 'lead.convert': true } }] };
  assert.equal(uiForActor(ui, { userId: 'u', permissions: [], grants: granted }, model).actions.length, 1);
  // F11-3: an action names the objects its create steps make.
  assert.deepEqual(convert[0].creates, ['account', 'contact', 'opportunity']);
  assert.deepEqual(ui.actions.find(a => a.key === 'plan_activity').creates, ['activity']);
  assert.equal(ui.actions.find(a => a.key === 'exclude').creates, undefined);
});

test('F11-3: a related list follows the child view named related; an actor who cannot read its sort field keeps the list without it', () => {
  const { uiForActor } = require('../dist');
  const model = load();
  const ui = buildUiModel(model, 'lead', 'en-US');
  const set = hidden => ({ sets: [{ key: 's', objects: { lead: { read: true }, activity: { read: true }, opportunity: { read: true } },
    fields: { lead: { '*': { read: true } }, activity: { '*': { read: true }, ...(hidden ? { planned_at: { read: false } } : {}) }, opportunity: { '*': { read: true } } } }] });
  assert.equal(uiForActor(ui, { userId: 'u', permissions: [], grants: set(false) }, model).related.find(r => r.object === 'activity').view, 'related');
  const narrowed = uiForActor(ui, { userId: 'u', permissions: [], grants: set(true) }, model).related.find(r => r.object === 'activity');
  assert.ok(narrowed);
  assert.equal(narrowed.view, undefined);
});

test('F10-6: a choice input of an action carries its active codes with labels', () => {
  const ui = buildUiModel(loadRuntimeModel(readMetadata()).model, 'lead', 'en-US');
  const inputs = ui.actions.find(a => a.key === 'exclude').inputs;
  assert.deepEqual(inputs.map(i => [i.key, i.type, i.required]), [['reason', 'enum', true], ['detail', 'text', false]]);
  assert.deepEqual(inputs[0].options.map(o => o.code), ['NOT_INTERESTED', 'NOT_FIT', 'OTHER']);
  assert.ok(inputs[0].options.every(o => o.label && o.label !== o.code));
});
