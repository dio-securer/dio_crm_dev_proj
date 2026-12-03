// F11-5: the version screen's routes. The list and the comparison are admin work (config.edit); going back to a chosen
// version is a publish (config.publish.scope) with the usual checks and acknowledgement of widened access. Signed-in users
// only; the engine (VersionHistory) checks the permissions. A refusal is an HTTP answer, never a 500.
import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ADMIN_PERMISSIONS, VersionError } from '@dio-crm/engine';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { MetadataAdminService } from './metadata-admin.controller';
import { acknowledgedOf, versionActorOf, versionHttp } from './metadata-admin';

const ID = /^[1-9][0-9]{0,14}$/;
const bad = (code: string) => new HttpException({ statusCode: 400, error: code, issues: [] }, 400);
const idOf = (raw: unknown, code: string) => { if (typeof raw !== 'string' || !ID.test(raw)) throw bad(code); return Number(raw); };
async function run<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw versionHttp(error); }
}

@Controller('api/engine/metadata/versions')
@UseGuards(AuthGuard)
export class MetadataHistoryController {
  constructor(private readonly svc: MetadataAdminService) {}

  /** Newest first: `?limit=1-100&before=<id>`; the answer's `next` is the `before` of the next page. */
  @Get()
  list(@Req() req: AuthenticatedRequest, @Query('limit') limit: unknown, @Query('before') before: unknown) {
    return run(async () => {
      const actor = versionActorOf(req.authUser);
      const n = limit === undefined ? undefined : typeof limit === 'string' && /^[1-9][0-9]{0,2}$/.test(limit) && Number(limit) <= 100 ? Number(limit) : -1;
      if (n === -1) throw bad('BAD_LIMIT');
      return this.svc.history.list(actor, n, before === undefined ? undefined : idOf(before, 'BAD_BEFORE'));
    });
  }

  /** `?from=<id>&to=<id>`: the files that differ, with the lines added and removed. */
  @Get('compare')
  compare(@Req() req: AuthenticatedRequest, @Query('from') from: unknown, @Query('to') to: unknown) {
    return run(async () => this.svc.history.compare(versionActorOf(req.authUser), idOf(from, 'BAD_VERSION'), idOf(to, 'BAD_VERSION')));
  }

  /** Publishes a copy of a replaced version. Body: nothing, or `{ acknowledged: [...] }` as a refused publish listed them. */
  @Post(':id/restore')
  @HttpCode(200)
  restore(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return run(async () => {
      const actor = versionActorOf(req.authUser);
      // The permission is checked before the body is read, as publish does.
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.publish)) throw new VersionError('FORBIDDEN');
      if (!ID.test(id)) throw new VersionError('NOT_FOUND');
      const v = await this.svc.history.restore(actor, Number(id), acknowledgedOf(body));
      return { id: v.id, status: v.status };
    });
  }
}
