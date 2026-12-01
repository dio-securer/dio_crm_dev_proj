// The request body of metadata staging (F5-5): a version is the whole metadata folder in one JSON body, which outgrew the
// default 100 KB JSON limit once the F5 terms were added. Only the staging route gets a larger limit; every other route
// keeps the default. Registered before Nest's own parser, which then skips the already-read body (`_body`).
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const METADATA_BODY_PATH = '/api/engine/metadata/versions';
export const METADATA_BODY_LIMIT = 2 * 1024 * 1024;

export function metadataBodyParser(limit = METADATA_BODY_LIMIT) {
  return (req: Request & { _body?: boolean }, res: Response, next: NextFunction) => {
    if (req.method !== 'POST' || req.path !== '/' || !(req.headers['content-type'] ?? '').startsWith('application/json')) return next();
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) over = true; else if (!over) chunks.push(chunk);
    });
    req.on('error', next);
    req.on('end', () => {
      if (over) { res.status(413).json({ statusCode: 413, error: 'PAYLOAD_TOO_LARGE' }); return; }
      try { req.body = size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
      catch { res.status(400).json({ statusCode: 400, error: 'BAD_JSON' }); return; }
      req._body = true;
      next();
    });
  };
}

/** Call before listen (and before init), so this parser runs ahead of Nest's. */
export function configureMetadataBody(app: INestApplication, limit = METADATA_BODY_LIMIT): void {
  app.use(METADATA_BODY_PATH, metadataBodyParser(limit));
}
