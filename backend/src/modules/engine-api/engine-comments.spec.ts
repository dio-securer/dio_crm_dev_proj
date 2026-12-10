// F15-2, F15-3: comments on engine records, and rows seen through read-only access rules (read and comment, never write).
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineComments } from './engine-comments';
import { EngineFiles } from './engine-files';
import { FolderStorage } from '../../integration/file-storage/file-storage';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const u1 = caller('u1'), u2 = caller('u2'), other = caller('u1', 2);
const ACC = 'metadata/objects/account';
const settings = (readOnlyAll: boolean, comments = true) => {
  let files = editJson(readMetadata(), `${ACC}/object.json`, d => { if (comments) d.comments = { enabled: true }; });
  if (readOnlyAll) files = editJson(files, `${ACC}/access.json`, d => { d.rules.push({ kind: 'all', readOnly: true }); });
  return files;
};
async function setup(readOnlyAll = true, comments = true) {
  const f = await engineFixture(settings(readOnlyAll, comments));
  const acc = await f.api.create(u1, 'account', { name: 'Seoul Hospital' });
  return { ...f, comments: new EngineComments(f.api, f.db), acc };
}
const fails = async (work: Promise<unknown>, status: number, code: string) =>
  expect(await work.then(() => undefined, e => ({ status: e.status, code: e.code }))).toEqual({ status, code });

describe('record comments (F15-2)', () => {
  it('adds, lists oldest first with the writer and time, and trims', async () => {
    const s = await setup(false);
    const a = await s.comments.add(u1, 'account', s.acc.id, { body: '  first  ' });
    await s.comments.add(u1, 'account', s.acc.id, { body: 'second' });
    expect(a).toMatchObject({ body: 'first', createdBy: 'u1', canDelete: true });
    const list = await s.comments.list(u1, 'account', s.acc.id);
    expect(list).toMatchObject({ enabled: true, canAdd: true, max: 2000 });
    expect(list.items.map(c => c.body)).toEqual(['first', 'second']);
  });

  it('refuses empty and too long bodies, and comments switched off', async () => {
    const s = await setup(false);
    await fails(s.comments.add(u1, 'account', s.acc.id, { body: '   ' }), 400, 'COMMENT_BODY');
    await fails(s.comments.add(u1, 'account', s.acc.id, { body: 'x'.repeat(2001) }), 400, 'COMMENT_BODY');
    await fails(s.comments.add(u1, 'account', s.acc.id, 'text'), 400, 'COMMENT_BODY');
    const off = await setup(false, false);
    await fails(off.comments.add(u1, 'account', off.acc.id, { body: 'x' }), 409, 'COMMENTS_OFF');
    expect((await off.comments.list(u1, 'account', off.acc.id)).canAdd).toBe(false);
  });

  it('is "not found" outside the record, another company, or for a comment of another record', async () => {
    const s = await setup(false);
    const c = await s.comments.add(u1, 'account', s.acc.id, { body: 'mine' });
    for (const who of [u2, other]) await fails(s.comments.list(who, 'account', s.acc.id), 404, 'RECORD_NOT_FOUND');
    const acc2 = await s.api.create(u1, 'account', { name: 'Other' });
    await fails(s.comments.remove(u1, 'account', acc2.id, c.id), 404, 'COMMENT_NOT_FOUND');
    await fails(s.comments.list(u1, 'account', 'x'), 404, 'RECORD_NOT_FOUND');
  });

  it('a reader through a read-only rule reads and comments, hides only their own', async () => {
    const s = await setup(true);
    const mine = await s.comments.add(u1, 'account', s.acc.id, { body: 'owner note' });
    const theirs = await s.comments.add(u2, 'account', s.acc.id, { body: 'support note' });
    const seen = await s.comments.list(u2, 'account', s.acc.id);
    expect(seen.items.map(c => [c.body, c.canDelete])).toEqual([['owner note', false], ['support note', true]]);
    await fails(s.comments.remove(u2, 'account', s.acc.id, mine.id), 403, 'OBJECT_ACCESS_DENIED');
    expect(await s.comments.remove(u2, 'account', s.acc.id, theirs.id)).toEqual({ id: theirs.id, deleted: true });
    expect((await s.comments.list(u1, 'account', s.acc.id)).items.map(c => c.body)).toEqual(['owner note']);
    const rows = await s.db.rows('SELECT deleted_by FROM crm_record_comment ORDER BY id');
    expect(rows.map((r: any) => r.deleted_by)).toEqual([null, 'u2']);
  });
});

describe('read-only access rules (F15-3)', () => {
  it('a read-only reader sees the record marked readOnly and cannot edit, delete or run actions', async () => {
    const s = await setup(true);
    expect(await s.api.get(u1, 'account', s.acc.id)).not.toHaveProperty('readOnly');
    expect(await s.api.get(u2, 'account', s.acc.id)).toMatchObject({ id: s.acc.id, readOnly: true });
    expect((await s.api.list(u2, 'account', {})).items.map(r => r.id)).toEqual([s.acc.id]);
    await fails(s.api.update(u2, 'account', s.acc.id, { name: 'Changed' }), 404, 'RECORD_NOT_FOUND');
    await fails(s.api.remove(u2, 'account', s.acc.id), 404, 'RECORD_NOT_FOUND');
    expect((await s.api.available(u2, 'account', s.acc.id)).actions).toEqual([]);
    expect((await s.api.update(u1, 'account', s.acc.id, { name: 'Changed' })).values.name).toBe('Changed');
    await fails(s.api.get(other, 'account', s.acc.id), 404, 'RECORD_NOT_FOUND');
  });

  it('the screen settings still offer edit to someone with writable rows', async () => {
    const s = await setup(true);
    expect((await s.api.ui(u2, 'account', 'ko-KR')).access).toMatchObject({ read: true, edit: true });
    const only = await engineFixture(editJson(readMetadata(), `${ACC}/access.json`, d => { d.rules = [{ kind: 'all', readOnly: true }]; }));
    expect((await only.api.ui(u2, 'account', 'ko-KR')).access).toMatchObject({ read: true, create: false, edit: false, delete: false });
  });

  it('files of a read-only row list and download but take no upload', async () => {
    const s = await setup(true);
    const files = new EngineFiles(s.api, s.db, new FolderStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'f15-files-'))), { maxBytes: 1000, maxPerRecord: 3, dailyBytes: 100000 });
    expect((await files.list(u2, 'account', s.acc.id)).canUpload).toBe(false);
    expect((await files.list(u1, 'account', s.acc.id)).canUpload).toBe(true);
  });
});
