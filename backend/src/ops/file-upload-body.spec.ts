// F14-5: the upload body is read before Nest (so the request-wide company lock is not held while bytes arrive), only for
// a signed-in caller, into a temporary file cut at the size limit, with its hash and first bytes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { JwtService } from '@nestjs/jwt';
import { fileUploadBody, type UploadRequest } from './file-upload-body';

const SECRET = 'x'.repeat(40), PATH = '/api/engine/objects/account/records/7/files';
const token = new JwtService({}).sign({ sub: 1, publicId: 'u1' }, { secret: SECRET });

async function serve(max = 100) {
  const seen: { file?: UploadRequest['uploadedFile']; exists?: boolean }[] = [];
  const app = express();
  app.use(fileUploadBody({ secret: SECRET, maxBytes: max }));
  app.post(PATH, (req, res) => { const f = (req as UploadRequest).uploadedFile; seen.push({ file: f, exists: f ? fs.existsSync(f.path) : undefined }); res.json({ ok: true }); });
  app.post('/api/other', (_req, res) => { res.json({ other: true }); });
  const server = await new Promise<http.Server>(ok => { const s = app.listen(0, () => ok(s)); });
  const port = (server.address() as AddressInfo).port;
  const send = (path: string, body: Buffer, headers: Record<string, string>) => new Promise<{ status: number; body: string }>(ok => {
    const r = http.request({ port, path, method: 'POST', headers: { 'content-type': 'application/octet-stream', ...headers } }, res => {
      let text = ''; res.on('data', c => { text += c; }); res.on('end', () => ok({ status: res.statusCode!, body: text }));
    });
    r.on('error', () => ok({ status: 0, body: '' }));
    r.end(body);
  });
  return { seen, send, close: () => new Promise(ok => server.close(ok)) };
}
const auth = { authorization: `Bearer ${token}`, 'x-file-name': encodeURIComponent('contract scan \u00e9.pdf') };

describe('file upload body (F14-5)', () => {
  it('stores the body in a temporary file with name, size, sha256 and head, and deletes it after the answer', async () => {
    const s = await serve(), bytes = Buffer.from('%PDF-1.7 hello');
    expect((await s.send(PATH, bytes, auth)).status).toBe(200);
    const f = s.seen[0].file!;
    expect([f.name, f.size, f.sha256, Buffer.from(f.head).toString()]).toEqual(['contract scan \u00e9.pdf', bytes.length, crypto.createHash('sha256').update(bytes).digest('hex'), bytes.toString()]);
    expect(s.seen[0].exists).toBe(true);
    await new Promise(r => setTimeout(r, 50));
    expect(fs.existsSync(f.path)).toBe(false);
    await s.close();
  });

  it('answers 401 without a valid token and 400 without a name, before reading; 413 above the limit, leaving no file', async () => {
    const s = await serve(10);
    expect((await s.send(PATH, Buffer.from('a'), { 'x-file-name': 'a.pdf' })).status).toBe(401);
    expect((await s.send(PATH, Buffer.from('a'), { ...auth, authorization: 'Bearer nope' })).status).toBe(401);
    expect((await s.send(PATH, Buffer.from('a'), { authorization: auth.authorization })).status).toBe(400);
    expect((await s.send(PATH, Buffer.alloc(11), auth)).status).toBe(413);
    expect((await s.send(PATH, Buffer.alloc(11), { ...auth, 'transfer-encoding': 'chunked' })).status).toBe(413);
    expect(s.seen).toEqual([]);
    expect((await s.send('/api/other', Buffer.from('a'), {})).body).toBe('{"other":true}');
    await s.close();
  });
});
