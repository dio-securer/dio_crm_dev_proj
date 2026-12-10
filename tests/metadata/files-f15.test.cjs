// F15-4: object.json files.mode / kinds / shareOffWhen: schema and R11_FILES.
const { test } = require('node:test');
const { m, variant, obj, expectIssue, expectClean, assert } = require('./helpers.cjs');
const P = 'objects[lead]/object/files';
const withFiles = files => variant(b => { obj(b, 'lead').object.files = files; });

test('latest, a code group of kinds and a share switch on an enum field are clean', () => {
  expectClean(withFiles({ enabled: true, mode: 'latest', kinds: 'lead_status', shareOffWhen: { field: 'status', values: ['NEW'] } }));
  expectClean(withFiles({ enabled: true, mode: 'all' }));
});

test('schema: mode is all or latest, no unknown keys', () => {
  for (const files of [{ enabled: true, mode: 'newest' }, { enabled: true, extra: 1 }, { enabled: true, shareOffWhen: { field: 'status', values: [] } }]) {
    assert.ok(m.validateBundle(withFiles(files)).some(i => i.code === 'M01_SCHEMA_INVALID'), JSON.stringify(files));
  }
});

test('R11_FILES: kinds names a code group; shareOffWhen an enum field and its codes', () => {
  expectIssue(withFiles({ enabled: true, kinds: 'no_such_group' }), 'R11_FILES', `${P}/kinds`);
  expectIssue(withFiles({ enabled: true, shareOffWhen: { field: 'phone', values: ['x'] } }), 'R11_FILES', `${P}/shareOffWhen/field`);
  expectIssue(withFiles({ enabled: true, shareOffWhen: { field: 'status', values: ['NOPE'] } }), 'R11_FILES', `${P}/shareOffWhen/values[#0]`);
});
