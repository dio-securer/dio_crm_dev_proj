// The version screen (F11-5): the list newest first in pages, the comparison of two versions line by line, and going back to
// a chosen version (a new version with its files, published with the usual checks; a refused one leaves no copy).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MetadataVersions, VersionError, VersionHistory, diffFiles, lineDiff, memoryVersionStore } = require('../dist');
const { readMetadata } = require('./metadata-files.cjs');

const ADMIN = { userId: 'ad', permissions: ['config.edit', 'config.publish.scope'] };
const EDITOR = { userId: 'ed', permissions: ['config.edit'] };
const rejects = (p, code) => assert.rejects(p, e => e instanceof VersionError && e.code === code);
const edit = (files, path, change) => files.map(f => (f.path === path ? { ...f, content: change(f.content) } : f));
const TERMS = 'metadata/terms/en-US/opportunity.json';

async function setup() {
  const versions = new MetadataVersions(memoryVersionStore());
  const v1 = await versions.stage(readMetadata(), 'seed', 'first');
  await versions.publish(v1, 'seed');
  const v2 = await versions.stage(edit(readMetadata(), TERMS, c => c.replace('"Won"', '"Won deal"')), 'ad', 'rename', v1);
  await versions.publish(v2, 'ad');
  return { versions, history: new VersionHistory(versions), v1, v2 };
}

test('line diff: kept, removed and added lines; long unchanged runs folded', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), [{ op: '=', text: 'a' }, { op: '-', text: 'b' }, { op: '+', text: 'B' }, { op: '=', text: 'c' }]);
  const long = Array.from({ length: 20 }, (_, i) => `l${i}`);
  const d = lineDiff(long.join('\n'), [...long.slice(0, 10), 'new', ...long.slice(10)].join('\n'));
  assert.deepEqual(d, [{ op: 'skip', count: 8 }, { op: '=', text: 'l8' }, { op: '=', text: 'l9' }, { op: '+', text: 'new' }, { op: '=', text: 'l10' }, { op: '=', text: 'l11' }, { op: 'skip', count: 8 }]);
  assert.deepEqual(diffFiles([{ path: 'x', content: '1' }, { path: 'y', content: 'same' }], [{ path: 'y', content: 'same' }, { path: 'z', content: '2' }]).map(f => `${f.path}:${f.change}`), ['x:removed', 'z:added']);
});

test('line diff: CRLF and LF lines are the same; a file that changed only its line endings is not listed', () => {
  const lf = '{\n  "a": 1,\n  "b": false\n}', crlf = lf.replace(/\n/g, '\r\n');
  const d = lineDiff(crlf, lf.replace('false', 'true')).filter(l => l.op === '+' || l.op === '-');
  assert.deepEqual(d, [{ op: '-', text: '  "b": false' }, { op: '+', text: '  "b": true' }]);
  assert.deepEqual(diffFiles([{ path: 'x', content: crlf }], [{ path: 'x', content: lf }]), []);
});

test('list: newest first, in pages, with the published one; admins only', async () => {
  const { versions, history, v1, v2 } = await setup();
  const v3 = await versions.stage(readMetadata(), 'ad', 'draft');
  const page = await history.list(ADMIN, 2);
  assert.deepEqual(page.items.map(v => `${v.id}:${v.status}:${v.note ?? ''}`), [`${v3}:staging:draft`, `${v2}:published:rename`]);
  assert.equal(page.publishedId, v2);
  assert.equal(page.canPublish, true);
  assert.equal(page.next, v2);
  const rest = await history.list(EDITOR, 2, page.next);
  assert.deepEqual(rest.items.map(v => v.id), [v1]);
  assert.equal(rest.next, undefined);
  assert.equal(rest.canPublish, false);
  assert.equal(rest.items[0].createdBy, 'seed');
  assert.ok(!('files' in rest.items[0]));
  await rejects(history.list({ userId: 'x', permissions: [] }), 'FORBIDDEN');
});

test('compare: reads one version at a time (a request transaction takes one query at a time)', async () => {
  const store = memoryVersionStore();
  let open = 0, most = 0;
  const one = { ...store, async transaction(work) { open += 1; most = Math.max(most, open); try { await new Promise(r => setImmediate(r)); return await store.transaction(work); } finally { open -= 1; } } };
  const versions = new MetadataVersions(one);
  const v1 = await versions.stage(readMetadata(), 'seed', 'first');
  const v2 = await versions.stage(edit(readMetadata(), TERMS, c => c.replace('"Won"', '"Won deal"')), 'ad', 'rename', v1);
  most = 0;
  assert.equal((await new VersionHistory(versions).compare(ADMIN, v1, v2)).files.length, 1);
  assert.equal(most, 1);
});

test('compare: the changed files with their lines', async () => {
  const { history, v1, v2 } = await setup();
  const { files } = await history.compare(ADMIN, v1, v2);
  assert.deepEqual(files.map(f => `${f.path}:${f.change}`), [`${TERMS}:changed`]);
  const lines = files[0].lines.filter(l => l.op === '+' || l.op === '-').map(l => `${l.op}${l.text.trim()}`);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('-') && lines[0].includes('"Won"') && lines[1].startsWith('+') && lines[1].includes('"Won deal"'));
  assert.deepEqual((await history.compare(ADMIN, v2, v2)).files, []);
  await rejects(history.compare(ADMIN, v1, 999), 'NOT_FOUND');
});

test('restore: publishes a copy of a chosen version; only a replaced one; publishers only; a refusal leaves no copy', async () => {
  const { versions, history, v1, v2 } = await setup();
  await rejects(history.restore(EDITOR, v1), 'FORBIDDEN');
  await rejects(history.restore(ADMIN, v2), 'BAD_STATE');
  await rejects(history.restore(ADMIN, 999), 'NOT_FOUND');
  const back = await history.restore(ADMIN, v1);
  assert.equal(back.status, 'published');
  assert.equal(back.note, `restore #${v1}`);
  assert.equal(back.previousId, v2);
  assert.deepEqual(back.files, (await versions.version(v1)).files);
  assert.deepEqual((await history.compare(ADMIN, v1, back.id)).files, []);
  // The one-step rollback still goes to the version before.
  assert.equal((await versions.rollback('ad')).id, v2);
  // A refused publish (here: the comparison) leaves no copy behind: it is discarded.
  const failing = Object.create(versions);
  failing.publish = async () => { throw new VersionError('INCOMPATIBLE'); };
  await rejects(new VersionHistory(failing).restore(ADMIN, v1), 'INCOMPATIBLE');
  const newest = (await history.list(ADMIN, 1)).items[0];
  assert.equal(newest.status, 'discarded');
  assert.equal(newest.note, `restore #${v1}`);
});
