// F14-3: the rules of an attached file (docs/framework/design/F14-definition.md, decision 6): allowed extensions, the
// content check of the first bytes, the shown name, the server-made storage key, and the object flag in the screen model.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FILE_EXTENSIONS, buildUiModel, cleanFileName, contentTypeOf, extensionOf, headMatches, loadRuntimeModel, storageKey } = require('../dist');
const { editJson, readMetadata } = require('./metadata-files.cjs');

const bytes = (...xs) => Uint8Array.from(xs.flatMap(x => typeof x === 'string' ? [...Buffer.from(x, 'latin1')] : [x]));
const PDF = bytes('%PDF-1.7\n'), PNG = bytes(0x89, 'PNG\r\n', 0x1a, '\n'), JPG = bytes(0xff, 0xd8, 0xff, 0xe0), GIF = bytes('GIF89a');
const ZIP = bytes('PK', 3, 4, 20, 0), OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), EXE = bytes('MZ', 0x90, 0);
const WEBP = bytes('RIFF', 0, 0, 0, 0, 'WEBP'), HEIC = bytes(0, 0, 0, 24, 'ftypheic'), TIF = bytes('II*', 0), TXT = bytes('a,b\r\n1,2');

test('the allowed extensions are exactly the approved list', () => {
  assert.deepEqual([...FILE_EXTENSIONS].sort(), ['csv', 'doc', 'docx', 'gif', 'heic', 'heif', 'hwp', 'hwpx', 'jpeg', 'jpg', 'pdf', 'png', 'ppt', 'pptx',
    'tif', 'tiff', 'txt', 'webp', 'xls', 'xlsx'].sort());
  assert.equal(extensionOf('Scan.PDF'), 'pdf');
  for (const name of ['a.exe', 'a.html', 'a.svg', 'a.zip', 'noext', 'a.', '.pdf.exe']) assert.equal(extensionOf(name), undefined, name);
  assert.equal(contentTypeOf('pdf'), 'application/pdf');
  assert.equal(contentTypeOf('docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(contentTypeOf('hwp'), 'application/octet-stream');
});

test('the first bytes must match the extension', () => {
  const ok = [['pdf', PDF], ['png', PNG], ['jpg', JPG], ['jpeg', JPG], ['gif', GIF], ['webp', WEBP], ['heic', HEIC], ['heif', HEIC], ['tif', TIF],
    ['tiff', bytes('MM', 0, '*')], ['docx', ZIP], ['xlsx', ZIP], ['pptx', ZIP], ['hwpx', ZIP], ['doc', OLE], ['xls', OLE], ['ppt', OLE], ['hwp', OLE],
    ['txt', TXT], ['csv', bytes(0xef, 0xbb, 0xbf, 'a;b')]];
  for (const [ext, head] of ok) assert.equal(headMatches(ext, head), true, ext);
  const bad = [['pdf', PNG], ['png', PDF], ['jpg', GIF], ['doc', EXE], ['docx', OLE], ['hwp', ZIP], ['txt', bytes('a', 0, 'b')], ['csv', bytes('MZ', 0)],
    ['pdf', bytes()], ['exe', EXE]];
  for (const [ext, head] of bad) assert.equal(headMatches(ext, head), false, ext);
});

test('the shown name loses path and control characters, is NFC and at most 200 characters; nothing left is no name', () => {
  assert.equal(cleanFileName('../../etc/passwd.pdf'), 'passwd.pdf');
  assert.equal(cleanFileName('C:\\Users\\a\\scan.pdf'), 'scan.pdf');
  assert.equal(cleanFileName('a\u0000b\u001fc.pdf'), 'abc.pdf');
  assert.equal(cleanFileName('e\u0301.pdf'), '\u00e9.pdf');
  const long = cleanFileName(`${'x'.repeat(300)}.pdf`);
  assert.equal(long.length, 200);
  assert.ok(long.endsWith('.pdf'));
  for (const name of ['', '   ', '../', '\u0000']) assert.equal(cleanFileName(name), undefined, JSON.stringify(name));
});

test('the storage key is made by the server from company, object, month and id', () => {
  assert.equal(storageKey('01', 'account', new Date('2026-12-09T23:30:00Z'), 'b3f1c2d4-0000-4000-8000-000000000001'), '01/account/2026/12/b3f1c2d4-0000-4000-8000-000000000001');
  assert.throws(() => storageKey('../x', 'account', new Date(), 'b3f1c2d4-0000-4000-8000-000000000001'));
  assert.throws(() => storageKey('01', 'account', new Date(), 'not-a-uuid'));
});

test('an object with files.enabled carries it into the screen model; without it nothing; a wrong value is refused', () => {
  const on = editJson(readMetadata(), 'metadata/objects/contact/object.json', o => { o.files = { enabled: true }; });
  const model = loadRuntimeModel(on).model;
  assert.deepEqual(buildUiModel(model, 'contact', 'ko-KR').files, { enabled: true });
  assert.equal(buildUiModel(model, 'lead', 'ko-KR').files, undefined);
  const bad = editJson(readMetadata(), 'metadata/objects/contact/object.json', o => { o.files = { enabled: 'yes' }; });
  assert.ok(loadRuntimeModel(bad).issues.some(i => i.severity === 'error'));
});
