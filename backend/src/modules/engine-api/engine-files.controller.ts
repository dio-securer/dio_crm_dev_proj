// Routes of record files (F14-5). The upload body was already read by src/ops/file-upload-body.ts; the logic and every
// permission check are in engine-files.ts.
import { Controller, Delete, Get, HttpCode, Injectable, Param, Post, Query, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { fileStorageFrom } from '../../integration/file-storage/file-storage';
import type { UploadRequest } from '../../ops/file-upload-body';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { EngineFiles } from './engine-files';
import { EngineApiError } from './engine-records';

@Injectable()
export class EngineFilesService {
  readonly files: EngineFiles;
  constructor(api: EngineApiService, db: DatabaseService) {
    this.files = new EngineFiles(api.records, db, fileStorageFrom(env),
      { maxBytes: env.FILE_MAX_BYTES, maxPerRecord: env.FILE_MAX_PER_RECORD, dailyBytes: env.FILE_DAILY_BYTES });
  }
}

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}
/** `filename*` in UTF-8 (RFC 5987) and a plain ASCII fallback. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

@Controller('api/engine/objects')
@UseGuards(AuthGuard)
export class EngineFilesController {
  constructor(private readonly svc: EngineFilesService) {}

  @Get(':object/records/:id/files')
  list(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.svc.files.list(callerOf(req.authUser), object, id));
  }

  @Post(':object/records/:id/files')
  upload(@Req() req: AuthenticatedRequest & UploadRequest, @Param('object') object: string, @Param('id') id: string, @Query('kind') kind?: string) {
    return answer(() => {
      if (!req.uploadedFile) throw new EngineApiError(400, 'FILE_MISSING');
      return this.svc.files.upload(callerOf(req.authUser), object, id, req.uploadedFile, typeof kind === 'string' && kind ? kind : undefined);
    });
  }

  @Get(':object/records/:id/files/events')
  events(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.svc.files.events(callerOf(req.authUser), object, id));
  }

  @Get(':object/records/:id/files/:fileId')
  async download(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response, @Param('object') object: string, @Param('id') id: string,
    @Param('fileId') fileId: string) {
    const { file, stream } = await answer(() => this.svc.files.download(callerOf(req.authUser), object, id, fileId));
    res.setHeader('content-type', file.contentType);
    res.setHeader('content-length', String(file.size));
    res.setHeader('content-disposition', attachment(file.name));
    res.setHeader('cache-control', 'private, no-store');
    return new StreamableFile(stream);
  }

  @Post(':object/records/:id/files/:fileId/share')
  @HttpCode(200)
  share(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Param('fileId') fileId: string) {
    return answer(() => this.svc.files.share(callerOf(req.authUser), object, id, fileId));
  }

  @Delete(':object/records/:id/files/:fileId')
  @HttpCode(200)
  remove(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Param('fileId') fileId: string) {
    return answer(() => this.svc.files.remove(callerOf(req.authUser), object, id, fileId));
  }
}
