// Routes of the common codes (the admin screen and the choice fields). Signed-in users only; the service checks config.edit
// for admin work and keeps each actor to its own company. A refusal is an HTTP answer, never a 500.
import { Body, Controller, ForbiddenException, Get, HttpException, Injectable, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { DatabaseService } from '../../database/database.service';
import { CommonCodeError, CommonCodes } from './common-codes';
import type { CodeActor } from './common-codes';

@Injectable()
export class CommonCodeService extends CommonCodes { constructor(db: DatabaseService) { super(db); } }

const actorOf = (req: AuthenticatedRequest): CodeActor => {
  const u = req.authUser;
  if (!u || typeof u.publicId !== 'string' || !u.publicId) throw new ForbiddenException();
  return { userId: u.publicId, permissions: Array.isArray(u.permissions) ? [...u.permissions] : [], ...(Number.isInteger(u.companyId) ? { companyId: u.companyId } : {}) };
};
const http = (e: unknown) => {
  if (!(e instanceof CommonCodeError)) return e;
  const status = e.code === 'FORBIDDEN' ? 403 : e.code === 'BAD_CODE' ? 400 : 409;
  return new HttpException({ statusCode: status, error: e.code }, status);
};
const run = <T>(work: () => Promise<T>) => work().catch(e => { throw http(e); });
type Body = Record<string, unknown> | null;
const str = (b: Body, k: string) => (b && typeof b[k] === 'string' ? (b[k] as string) : '');

@Controller('api/engine/base-codes')
@UseGuards(AuthGuard)
export class BaseCodeController {
  constructor(private readonly svc: CommonCodeService) {}

  @Get()
  groups(@Req() req: AuthenticatedRequest) { return run(() => this.svc.groups(actorOf(req))); }

  /** F13-307: a pasted ERP list (body text); ?apply=1 writes it, otherwise a preview. */
  @Post('pasted')
  pasted(@Req() req: AuthenticatedRequest, @Body() b: Body, @Query('apply') apply?: string) { return run(() => this.svc.pasted(actorOf(req), b?.text, apply === '1')); }

  /** ?all=1 for the admin list (config.edit); otherwise the codes a choice field offers. */
  @Get(':main')
  list(@Req() req: AuthenticatedRequest, @Param('main') main: string, @Query('all') all?: string) { return run(() => this.svc.list(actorOf(req), main, all !== '1')); }

  @Put(':main')
  saveGroup(@Req() req: AuthenticatedRequest, @Param('main') main: string, @Body() b: Body) {
    return run(() => this.svc.saveGroup(actorOf(req), { mainCd: main, nameKo: str(b, 'nameKo'), nameEn: str(b, 'nameEn') }));
  }

  @Put(':main/:sub')
  save(@Req() req: AuthenticatedRequest, @Param('main') main: string, @Param('sub') sub: string, @Body() b: Body) {
    return run(() => this.svc.save(actorOf(req), { mainCd: main, subCd: sub, nameKo: str(b, 'nameKo'), nameEn: str(b, 'nameEn'),
      useYn: b?.useYn === true, sortNo: typeof b?.sortNo === 'number' ? b.sortNo : Number.NaN }));
  }

  @Get(':main/import/preview')
  preview(@Req() req: AuthenticatedRequest, @Param('main') main: string) { return run(() => this.svc.preview(actorOf(req), main)); }

  @Post(':main/import')
  apply(@Req() req: AuthenticatedRequest, @Param('main') main: string) { return run(() => this.svc.apply(actorOf(req), main)); }
}
