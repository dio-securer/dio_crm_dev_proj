// F14-5: files of engine records (docs/framework/design/F14-definition.md, decisions 5-7): who may list, upload, download
// and delete, the rules every upload passes, the approval lock, the off switch, and the record delete.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { FolderStorage } from '../../integration/file-storage/file-storage';
import { EngineFiles, type ReceivedFile } from './engine-files';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n'), PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const LIMITS = { maxBytes: 1000, maxPerRecord: 3, dailyBytes: 100000 };
const u1 = caller('u1'), u2 = caller('u2'), other = caller('u1', 2);
const filesOn = (files = readMetadata(), objects = ['account', 'contact']) =>
  objects.reduce((f, o) => editJson(f, `metadata/objects/${o}/object.json`, d => { d.files = { enabled: true }; }), files);

async function setup(files = filesOn()) {
  const f = await engineFixture(files);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f14-files-')), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'f14-up-'));
  const storage = new FolderStorage(root);
  const api = new EngineFiles(f.api, f.db, storage, LIMITS);
  const received = (name: string, bytes: Buffer): ReceivedFile => {
    const p = path.join(temp, crypto.randomUUID());
    fs.writeFileSync(p, bytes);
    return { path: p, name, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), head: new Uint8Array(bytes.subarray(0, 512)) };
  };
  const stored = () => fs.readdirSync(root, { recursive: true }).filter(p => fs.statSync(path.join(root, String(p))).isFile());
  const read = async (s: NodeJS.ReadableStream) => { const parts: Buffer[] = []; for await (const c of s) parts.push(c as Buffer); return Buffer.concat(parts); };
  const acc = await f.api.create(u1, 'account', { name: 'Seoul Hospital' });
  return { ...f, files: api, received, stored, read, acc };
}
const fails = async (work: Promise<unknown>, status: number, code: string) =>
  expect(await work.then(() => undefined, e => ({ status: e.status, code: e.code }))).toEqual({ status, code });

describe('engine files (F14-5)', () => {
  it('uploads, lists, downloads the same bytes, and records every step', async () => {
    const s = await setup();
    const up = await s.files.upload(u1, 'account', s.acc.id, s.received('../../scan.PDF', PDF));
    expect(up).toMatchObject({ name: 'scan.PDF', size: PDF.length, contentType: 'application/pdf', uploadedBy: 'u1', canDelete: true });
    expect((await s.files.list(u1, 'account', s.acc.id))).toMatchObject({ enabled: true, canUpload: true, accept: expect.arrayContaining(['pdf']), items: [{ id: up.id, name: 'scan.PDF' }] });
    const got = await s.files.download(u1, 'account', s.acc.id, up.id);
    expect(await s.read(got.stream)).toEqual(PDF);
    expect(got.file.name).toBe('scan.PDF');
    expect((await s.files.events(u1, 'account', s.acc.id)).items.map(e => e.kind)).toEqual(['DOWNLOAD', 'UPLOAD']);
    expect(s.stored()).toHaveLength(1);
    expect(String(s.stored()[0])).toMatch(/^01[\\/]account[\\/]\d{4}[\\/]\d{2}[\\/][0-9a-f-]{36}$/);
  });

  it('acts as if there were nothing for someone outside the record, another company, or a file of another record', async () => {
    const s = await setup();
    const up = await s.files.upload(u1, 'account', s.acc.id, s.received('a.pdf', PDF));
    const acc2 = await s.api.create(u1, 'account', { name: 'Other' });
    for (const c of [u2, other]) {
      await fails(s.files.list(c, 'account', s.acc.id), 404, 'RECORD_NOT_FOUND');
      await fails(s.files.download(c, 'account', s.acc.id, up.id), 404, 'RECORD_NOT_FOUND');
    }
    await fails(s.files.download(u1, 'account', acc2.id, up.id), 404, 'FILE_NOT_FOUND');
    await fails(s.files.download(u1, 'account', s.acc.id, 'x'), 404, 'FILE_NOT_FOUND');
    const con = await s.api.create(u1, 'contact', { account: s.acc.id, surname: 'K' });
    await fails(s.files.download(u1, 'contact', con.id, up.id), 404, 'FILE_NOT_FOUND');
  });

  it('refuses a wrong type, a content that is not its extension, an empty name, too many files and a too large file, storing nothing', async () => {
    const s = await setup();
    await fails(s.files.upload(u1, 'account', s.acc.id, s.received('a.exe', PDF)), 400, 'FILE_TYPE');
    await fails(s.files.upload(u1, 'account', s.acc.id, s.received('a.pdf', PNG)), 400, 'FILE_CONTENT');
    await fails(s.files.upload(u1, 'account', s.acc.id, s.received('../', PDF)), 400, 'FILE_NAME');
    await fails(s.files.upload(u1, 'account', s.acc.id, { ...s.received('a.pdf', PDF), size: 1001 }), 413, 'FILE_TOO_LARGE');
    expect(s.stored()).toEqual([]);
    for (const n of [1, 2, 3]) await s.files.upload(u1, 'account', s.acc.id, s.received(`${n}.png`, PNG));
    await fails(s.files.upload(u1, 'account', s.acc.id, s.received('4.png', PNG)), 409, 'FILE_LIMIT');
    expect(s.stored()).toHaveLength(3);
    const first = (await s.files.list(u1, 'account', s.acc.id)).items[2];
    await s.files.remove(u1, 'account', s.acc.id, first.id);
    expect((await s.files.upload(u1, 'account', s.acc.id, s.received('4.png', PNG))).name).toBe('4.png');
  });

  it('stops a person at the daily amount', async () => {
    const s = await setup();
    const api = new EngineFiles(s.api, s.db, new FolderStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'f14-d-'))), { ...LIMITS, dailyBytes: PDF.length * 2 });
    await api.upload(u1, 'account', s.acc.id, s.received('1.pdf', PDF));
    await api.upload(u1, 'account', s.acc.id, s.received('2.pdf', PDF));
    await fails(api.upload(u1, 'account', s.acc.id, s.received('3.pdf', PDF)), 429, 'FILE_DAILY_LIMIT');
  });

  it('without files on the object: nothing listed and no upload; turned off later: the files stay readable, no upload or delete', async () => {
    const s = await setup();
    const con = await s.api.create(u1, 'contact', { account: s.acc.id, surname: 'K' });
    const up = await s.files.upload(u1, 'contact', con.id, s.received('a.pdf', PDF));
    await s.publish(filesOn(readMetadata(), ['account']));
    expect(await s.files.list(u1, 'contact', con.id)).toMatchObject({ enabled: false, canUpload: false, items: [{ id: up.id, canDelete: false }] });
    expect(await s.read((await s.files.download(u1, 'contact', con.id, up.id)).stream)).toEqual(PDF);
    await fails(s.files.upload(u1, 'contact', con.id, s.received('b.pdf', PDF)), 409, 'FILES_OFF');
    await fails(s.files.remove(u1, 'contact', con.id, up.id), 409, 'FILES_OFF');
    const lead = await s.api.create(u1, 'lead', { hospital_name: 'H', status: 'NEW' });
    expect(await s.files.list(u1, 'lead', lead.id)).toMatchObject({ enabled: false, canUpload: false, items: [] });
  });

  it('a reader without edit may download but not upload or delete; the uploader may delete, others need the delete grant', async () => {
    const files = editJson(filesOn(readMetadata({ security: true })), 'metadata/security/permission-sets.json', doc => {
      const set = doc.items.find((x: { key: string }) => x.key === 'lead_sales');
      set.objects.account = { read: true, create: true, edit: true, delete: false };
    });
    const s = await setup(files);
    const rep = caller('u1', 1, { roles: ['SALES_REP'] }), mgr = caller('m1', 1, { roles: ['HQ_MANAGER'], subtreeIds: ['u1'] });
    const ro = caller('r1', 1, { roles: ['SALES_REP'], memberIds: ['u1'] });
    const acc = await s.api.create(rep, 'account', { name: 'A' });
    const up = await s.files.upload(rep, 'account', acc.id, s.received('a.pdf', PDF));
    // Edit without delete: someone else's file cannot be deleted.
    await fails(s.files.remove(ro, 'account', acc.id, up.id), 403, 'OBJECT_ACCESS_DENIED');
    const noEdit = editJson(files, 'metadata/security/permission-sets.json', doc => {
      doc.items.find((x: { key: string }) => x.key === 'lead_sales').objects.account.edit = false;
    });
    await s.publish(noEdit);
    expect(await s.files.list(ro, 'account', acc.id)).toMatchObject({ canUpload: false, items: [{ canDelete: false }] });
    await s.files.download(ro, 'account', acc.id, up.id);
    await fails(s.files.upload(ro, 'account', acc.id, s.received('b.pdf', PDF)), 403, 'OBJECT_ACCESS_DENIED');
    await fails(s.files.remove(rep, 'account', acc.id, up.id), 403, 'OBJECT_ACCESS_DENIED');
    expect((await s.files.list(mgr, 'account', acc.id)).items[0].canDelete).toBe(true);
    expect(await s.files.remove(mgr, 'account', acc.id, up.id)).toEqual({ id: up.id, deleted: true });
    await fails(s.files.download(rep, 'account', acc.id, up.id), 404, 'FILE_NOT_FOUND');
  });

  it('refuses upload and delete while the record waits for approval', async () => {
    const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
    const f = await engineFixture(filesOn(readMetadata({ security: true }), ['lead']), { approved: async () => chart });
    const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] });
    const api = new EngineFiles(f.api, f.db, new FolderStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'f14-a-'))), LIMITS);
    const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f14-u-')), 'x');
    fs.writeFileSync(p, PDF);
    const rec = () => ({ path: p, name: 'a.pdf', size: PDF.length, sha256: 'b'.repeat(64), head: new Uint8Array(PDF) });
    const lead = await f.api.create(rep, 'lead', { hospital_name: 'More' });
    const up = await api.upload(rep, 'lead', lead.id, rec());
    await f.api.action(rep, 'lead', lead.id, 'exclude', { reason: 'duplicate hospital' });
    await fails(api.upload(rep, 'lead', lead.id, rec()), 409, 'APPROVAL_PENDING');
    await fails(api.remove(rep, 'lead', lead.id, up.id), 409, 'APPROVAL_PENDING');
    expect((await api.list(rep, 'lead', lead.id)).items).toHaveLength(1);
  });

  it('a deleted record takes its files with it', async () => {
    const s = await setup();
    await s.files.upload(u1, 'account', s.acc.id, s.received('a.pdf', PDF));
    await s.api.remove(u1, 'account', s.acc.id);
    const rows = await s.db.rows('SELECT deleted_by FROM crm_record_file');
    expect(rows).toEqual([{ deleted_by: 'u1' }]);
  });
});
