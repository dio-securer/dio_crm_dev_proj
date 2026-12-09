// F12-3, F12-4: the menu editor's routes and "see as this role". Staging only; publish and rollback are the version routes
// (metadata-admin.controller.ts). Signed-in users only; config.edit is checked by the engine (MenuAdmin).
import { Body, Controller, Get, HttpException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ADMIN_PERMISSIONS, VersionError } from '@dio-crm/engine';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { MetadataAdminService } from './metadata-admin.controller';
import { versionActorOf, versionHttp } from './metadata-admin';

const ID = /^[1-9][0-9]{0,14}$/;
const bad = (code: string) => new HttpException({ statusCode: 400, error: code, issues: [] }, 400);
async function run<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw versionHttp(error); }
}

@Controller('api/engine/metadata/menu')
@UseGuards(AuthGuard)
export class MetadataMenuController {
  constructor(private readonly svc: MetadataAdminService) {}

  @Get()
  index(@Req() req: AuthenticatedRequest) { return run(() => this.svc.menu.index(versionActorOf(req.authUser))); }

  /** `?role=SALES_REP&companyCode=DIO&locale=ko-KR`: what that role sees in that company. Read only. */
  @Get('preview')
  preview(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return run(() => this.svc.menu.preview({ role: query.role, companyCode: query.companyCode, locale: query.locale }, versionActorOf(req.authUser)));
  }

  /** Body `{ changes: [{ op: 'set' | 'add', id, … }], baseVersionId, note? }`. 409 STALE_BASE, 422 refusals or load checks. */
  @Post()
  stage(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return run(async () => {
      const actor = versionActorOf(req.authUser);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new VersionError('FORBIDDEN');
      const b = body as { changes?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['changes', 'note', 'baseVersionId'].includes(k))) throw bad('BAD_MENU');
      if (typeof b.baseVersionId !== 'number' || !Number.isSafeInteger(b.baseVersionId) || b.baseVersionId < 1) throw bad('BAD_BASE_VERSION');
      if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 500)) throw bad('BAD_NOTE');
      return this.svc.menu.stage({ changes: b.changes, baseVersionId: b.baseVersionId, ...(typeof b.note === 'string' ? { note: b.note } : {}) }, actor);
    });
  }

  @Get('versions/:id/files')
  files(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return run(async () => {
      if (!ID.test(id)) throw new VersionError('NOT_FOUND');
      return { files: await this.svc.menu.changedFiles(Number(id), versionActorOf(req.authUser)) };
    });
  }
}
