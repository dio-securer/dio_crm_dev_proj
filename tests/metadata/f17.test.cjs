// F17-1, F17-2: company settings (settings.json), unique field groups (`uniqueKeys`) and parent fields copied onto rows (`lines.copy`).
const { test } = require('node:test');
const { m, variant, obj, expectIssue, expectClean, assert } = require('./helpers.cjs');

const codes = b => b.codes.groups.push({ key: 'activity_type', values: [{ code: 'VISIT', labelKey: 'code.tier.a', active: true, order: 0 }] });
const settings = items => b => { codes(b); b.settings = { items }; };

test('settings of the known keys with values of their kind are clean, and a company value wins', () => {
  const items = [
    { key: 'target_actual_basis', value: 'order_amount', companies: [{ companyCodes: ['01'], value: 'erp_sales' }] },
    { key: 'visit_idle_days', value: 30 }, { key: 'visit_activity_types', value: ['VISIT'] }, { key: 'visit_requires_out', value: true },
  ];
  const b = variant(settings(items));
  expectClean(b);
  assert.equal(m.settingFor(b.settings, 'target_actual_basis', '01'), 'erp_sales');
  assert.equal(m.settingFor(b.settings, 'target_actual_basis', '49'), 'order_amount');
  assert.equal(m.settingFor(b.settings, 'target_actual_basis', undefined), 'order_amount');
  assert.equal(m.settingFor(b.settings, 'nope', '01'), undefined);
});

test('C15: unknown key, value of the wrong kind, unknown code, a company twice; R08: a key twice', () => {
  expectIssue(variant(settings([{ key: 'nope', value: 1 }])), 'C15_SETTING', 'settings/items[nope]/key');
  expectIssue(variant(settings([{ key: 'target_actual_basis', value: 'guess' }])), 'C15_SETTING', 'settings/items[target_actual_basis]/value');
  expectIssue(variant(settings([{ key: 'visit_idle_days', value: 0 }])), 'C15_SETTING', 'settings/items[visit_idle_days]/value');
  expectIssue(variant(settings([{ key: 'visit_idle_days', value: 2.5 }])), 'C15_SETTING', 'settings/items[visit_idle_days]/value');
  expectIssue(variant(settings([{ key: 'visit_requires_out', value: 'yes' }])), 'C15_SETTING', 'settings/items[visit_requires_out]/value');
  expectIssue(variant(settings([{ key: 'visit_activity_types', value: ['CALL'] }])), 'C15_SETTING', 'settings/items[visit_activity_types]/value');
  expectIssue(variant(settings([{ key: 'visit_activity_types', value: [] }])), 'C15_SETTING', 'settings/items[visit_activity_types]/value');
  expectIssue(variant(settings([{ key: 'visit_idle_days', value: 30, companies: [{ companyCodes: ['49'], value: 'x' }] }])),
    'C15_SETTING', 'settings/items[visit_idle_days]/companies[#0]/value');
  expectIssue(variant(settings([{ key: 'visit_idle_days', value: 30, companies: [{ companyCodes: ['49'], value: 10 }, { companyCodes: ['49'], value: 20 }] }])),
    'C15_SETTING', 'settings/items[visit_idle_days]/companies[#1]/companyCodes');
  expectIssue(variant(settings([{ key: 'visit_idle_days', value: 30 }, { key: 'visit_idle_days', value: 40 }])), 'R08_DUPLICATE_KEY', 'settings/items[visit_idle_days]');
});

test('settings.json is read and written as a global file', () => {
  const b = variant(settings([{ key: 'visit_idle_days', value: 30 }]));
  const files = m.filesFromBundle(b);
  assert.ok(files.some(f => f.path === 'metadata/settings.json'));
  assert.deepEqual(m.bundleFromFiles(files).bundle.settings, b.settings);
});

test('uniqueKeys of live fields are clean; C16 for a repeated field or group, R02 for an unknown field', () => {
  expectClean(variant(b => { obj(b, 'lead').object.uniqueKeys = [['name', 'next_call'], ['phone']]; }));
  const at = 'objects[lead]/object/uniqueKeys[#0]';
  expectIssue(variant(b => { obj(b, 'lead').object.uniqueKeys = [['name', 'name']]; }), 'C16_UNIQUE_KEY', at);
  expectIssue(variant(b => { obj(b, 'lead').object.uniqueKeys = [['name', 'phone'], ['phone', 'name']]; }), 'C16_UNIQUE_KEY', 'objects[lead]/object/uniqueKeys[#1]');
  expectIssue(variant(b => { obj(b, 'lead').object.uniqueKeys = [['old_phone']]; }), 'C16_UNIQUE_KEY', `${at}[#0]`);
  expectIssue(variant(b => { obj(b, 'lead').object.uniqueKeys = [['nope']]; }), 'R02_UNKNOWN_FIELD', `${at}[#0]`);
});

test('lines.copy of a field both objects have, with the same type, outside the columns; C13 otherwise', () => {
  const lines = copy => b => { obj(b, 'account').object.lines = [{ object: 'lead', via: 'account', columns: ['score', 'phone'], copy }]; };
  expectClean(variant(lines(['name'])));
  const at = 'objects[account]/object/lines[lead]';
  expectIssue(variant(lines(['next_call'])), 'C13_LINES', at);
  expectIssue(variant(lines(['score'])), 'C13_LINES', at);
  expectIssue(variant(lines(['account'])), 'C13_LINES', at);
  expectIssue(variant(b => { lines(['name'])(b); obj(b, 'lead').object.fields.find(f => f.key === 'name').type = 'date'; delete obj(b, 'lead').object.fields.find(f => f.key === 'name').maxLength; }), 'C13_LINES', at);
});
