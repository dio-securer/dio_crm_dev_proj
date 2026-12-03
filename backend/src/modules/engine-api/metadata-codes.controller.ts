// F11-4: the code editor's routes. Staging only; publish and rollback are the version routes (metadata-admin.controller.ts).
// Signed-in users only; config.edit is checked by the engine (CodeAdmin). A refusal is an HTTP answer, never a 500.
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ADMIN_PERMISSIONS, VersionError } from '@dio-crm/engine';
import { HttpException } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { MetadataAdminService } from './metadata-admin.controller';
import { versionActorOf, versionHttp } from './metadata-admin';

const ID = /^[1-9][0-9]{0,14}$/;
const bad = (code: string) => new HttpException({ statusCode: 400, error: code, issues: [] }, 400);
async function run<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw versionHttp(error); }
}

@Controller('api/engine/metadata/codes')
@UseGuards(AuthGuard)
export class MetadataCodeController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get()
  index(@Req() req: AuthenticatedRequest) { return run(() => this.svc.codes.index(versionActorOf(req.authUser))); }

  @Get(':group')
  read(@Req() req: AuthenticatedRequest, @Param('group') group: string) { return run(() => this.svc.codes.group(group, versionActorOf(req.authUser))); }

  /** Body `{ changes: [{ group, values }], baseVersionId, note? }`. 409 STALE_BASE, 422 refusals, load checks or the comparison. */
  @Post()
  stage(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return run(async () => {
      const actor = versionActorOf(req.authUser);
      // The permission is checked before the body is read, as the other editors do.
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new VersionError('FORBIDDEN');
      const b = body as { changes?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['changes', 'note', 'baseVersionId'].includes(k))) throw bad('BAD_CODES');
      if (typeof b.baseVersionId !== 'number' || !Number.isSafeInteger(b.baseVersionId) || b.baseVersionId < 1) throw bad('BAD_BASE_VERSION');
      if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 500)) throw bad('BAD_NOTE');
      return this.svc.codes.stage({ changes: b.changes, baseVersionId: b.baseVersionId, ...(typeof b.note === 'string' ? { note: b.note } : {}) }, actor);
    });
  }

  @Get('versions/:id/files')
  files(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return run(async () => {
      if (!ID.test(id)) throw new VersionError('NOT_FOUND');
      return { files: await this.svc.codes.changedFiles(Number(id), versionActorOf(req.authUser)) };
    });
  }
}
