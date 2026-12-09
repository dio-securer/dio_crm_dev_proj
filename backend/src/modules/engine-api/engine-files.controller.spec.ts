// F14-5 over HTTP: the upload body step, the real AuthGuard and the file routes; download headers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { FolderStorage } from '../../integration/file-storage/file-storage';
import { configureFileUploadBody } from '../../ops/file-upload-body';
import { EngineFiles } from './engine-files';
import { EngineFilesController, EngineFilesService, attachment } from './engine-files.controller';

let app: INestApplication, base = '', jwt: JwtService, accId = '';
const token = () => jwt.sign({ sub: 1, publicId: 'u1', loginId: 'u1', name: 'u1', companyId: 1, companyCode: '01', roles: ['BRANCH_MANAGER'], permissions: [] }, { secret: env.JWT_ACCESS_SECRET });
const PDF = Buffer.from('%PDF-1.7 body');

beforeAll(async () => {
  const f = await engineFixture(editJson(readMetadata(), 'metadata/objects/account/object.json', d => { d.files = { enabled: true }; }));
  accId = (await f.api.create(caller('u1'), 'account', { name: 'A' })).id;
  const files = new EngineFiles(f.api, f.db, new FolderStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'f14-http-'))), { maxBytes: 100, maxPerRecord: 5, dailyBytes: 10000 });
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [EngineFilesController], providers: [AuthGuard, EngineFilesService] })
    .overrideProvider(EngineFilesService).useValue({ files }).compile();
  app = moduleRef.createNestApplication();
  configureFileUploadBody(app, { secret: env.JWT_ACCESS_SECRET, maxBytes: 100 });
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
});
afterAll(() => app.close());

const url = (rest = '') => `${base}/api/engine/objects/account/records/${accId}/files${rest}`;
const upload = (body: Buffer, name: string) => fetch(url(), { method: 'POST', body: new Uint8Array(body),
  headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) } });

describe('record files over HTTP (F14-5)', () => {
  it('uploads, lists and downloads as an attachment with the same bytes', async () => {
    const up = await upload(PDF, 'scan é "1".pdf');
    expect(up.status).toBe(201);
    const made = await up.json();
    const list = await (await fetch(url(), { headers: { authorization: `Bearer ${token()}` } })).json();
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([made.id]);
    const got = await fetch(url(`/${made.id}`), { headers: { authorization: `Bearer ${token()}` } });
    expect(got.status).toBe(200);
    expect(Buffer.from(await got.arrayBuffer())).toEqual(PDF);
    expect(got.headers.get('content-disposition')).toBe(attachment('scan é "1".pdf'));
    expect(got.headers.get('content-disposition')).toContain("filename*=UTF-8''scan%20%C3%A9%20%221%22.pdf");
    expect(got.headers.get('cache-control')).toBe('private, no-store');
    expect(got.headers.get('content-type')).toBe('application/pdf');
    const del = await fetch(url(`/${made.id}`), { method: 'DELETE', headers: { authorization: `Bearer ${token()}` } });
    expect(await del.json()).toEqual({ id: made.id, deleted: true });
  });

  it('refuses without a token, above the limit and with a wrong type, with the engine codes', async () => {
    expect((await fetch(url(), { method: 'POST', body: new Uint8Array(PDF), headers: { 'x-file-name': 'a.pdf' } })).status).toBe(401);
    expect((await upload(Buffer.alloc(101), 'a.pdf')).status).toBe(413);
    const wrong = await upload(PDF, 'a.exe');
    expect([wrong.status, (await wrong.json()).error]).toEqual([400, 'FILE_TYPE']);
    expect((await fetch(url('/999'), { headers: { authorization: `Bearer ${token()}` } })).status).toBe(404);
  });
});
