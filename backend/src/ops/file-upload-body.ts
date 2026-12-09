// The body of a file upload (F14-5, docs/framework/design/F14-definition.md "검토에서 나온 것" 1). Every signed-in request
// runs inside one transaction that holds the company's lock (customization/legacy-boundary.ts), so the bytes are read
// here, before Nest: only for a valid access token, cut at the size limit, into a temporary file the route then checks
// and stores. The body is the file itself (application/octet-stream); its name comes URI-encoded in `x-file-name`.
// The temporary file is deleted when the answer ends. Names and contents are never logged.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NextFunction, Request, Response } from 'express';

export const UPLOAD_PATH = /^\/api\/engine\/objects\/[a-z][a-z0-9_]{0,99}\/records\/[1-9][0-9]{0,14}\/files\/?$/;
export const HEAD_BYTES = 512;
export interface UploadedFile { path: string; name: string; size: number; sha256: string; head: Uint8Array }
export type UploadRequest = Request & { uploadedFile?: UploadedFile };

const refuse = (res: Response, status: number, error: string) => { res.status(status).json({ statusCode: status, error, errors: [] }); };
const nameOf = (raw: unknown) => { try { return typeof raw === 'string' && raw ? decodeURIComponent(raw) : undefined; } catch { return undefined; } };

export function fileUploadBody(o: { secret: string; maxBytes: number; dir?: string }) {
  const jwt = new JwtService({}), dir = o.dir ?? path.join(os.tmpdir(), 'dio-crm-upload');
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST' || !UPLOAD_PATH.test(req.path)) return next();
    const header = req.headers.authorization;
    try { if (!header?.startsWith('Bearer ')) throw new Error(); jwt.verify(header.slice(7), { secret: o.secret }); } catch { return refuse(res, 401, 'UNAUTHORIZED'); }
    const name = nameOf(req.headers['x-file-name']);
    if (!name) return refuse(res, 400, 'FILE_NAME');
    if (Number(req.headers['content-length'] ?? 0) > o.maxBytes) return refuse(res, 413, 'FILE_TOO_LARGE');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, crypto.randomUUID()), out = fs.createWriteStream(file, { flags: 'wx', mode: 0o600 });
    const hash = crypto.createHash('sha256'), head: Buffer[] = [];
    let size = 0, headSize = 0, done = false;
    const drop = () => fs.rm(file, { force: true }, () => undefined);
    const fail = (status: number, error: string) => { if (done) return; done = true; out.destroy(); req.unpipe(out); drop(); req.resume(); refuse(res, status, error); };
    res.on('close', drop);
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > o.maxBytes) return fail(413, 'FILE_TOO_LARGE');
      hash.update(chunk);
      if (headSize < HEAD_BYTES) { head.push(chunk.subarray(0, HEAD_BYTES - headSize)); headSize += Math.min(chunk.length, HEAD_BYTES - headSize); }
      if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
    });
    req.on('error', () => fail(400, 'UPLOAD_ABORTED'));
    out.on('error', () => fail(500, 'UPLOAD_FAILED'));
    req.on('end', () => {
      if (done) return;
      out.end(() => {
        if (done) return;
        done = true;
        (req as UploadRequest).uploadedFile = { path: file, name, size, sha256: hash.digest('hex'), head: new Uint8Array(Buffer.concat(head)) };
        next();
      });
    });
  };
}

export function configureFileUploadBody(app: INestApplication, o: { secret: string; maxBytes: number }): void {
  app.use(fileUploadBody(o));
}
