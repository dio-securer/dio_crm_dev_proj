// F3-2 routes for the org chart from the ERP import: take a snapshot after an import (config.edit), list the pending ones
// and approve one (platform publish permission, the same one metadata publish needs). Until a widening snapshot is
// approved the engine keeps the last approved chart (org-chart-snapshots.ts).
import { Body, Controller, Get, HttpCode, HttpException, Injectable, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ADMIN_PERMISSIONS } from '@dio-crm/engine';
import { AuthenticatedRequest, AuthGuard, type JwtPayload } from '../../security/security';
import { DatabaseService } from '../../database/database.service';
import { OrgChartSnapshots, SnapshotError } from '../../database/org-chart-snapshots';

const STATUS: Record<string, number> = { NOT_FOUND: 404, BAD_STATE: 409, NOT_LATEST: 409 };
const fail = (status: number, code: string) => new HttpException({ statusCode: status, error: code }, status);
const ID = /^[1-9][0-9]{0,14}$/, COMPANY = /^-?[1-9][0-9]{0,14}$/;

/** The admin's id, after checking the permission; nothing of the request is read before. */
export function adminOf(user: JwtPayload | undefined, permission: string): string {
  if (!user || typeof user.publicId !== 'string' || !user.publicId || !Array.isArray(user.permissions) || !user.permissions.includes(permission)) throw fail(403, 'FORBIDDEN');
  return user.publicId;
}

export class OrgChartAdmin {
  constructor(private readonly snapshots: OrgChartSnapshots) {}
  private async run<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (e) { if (e instanceof SnapshotError) throw fail(STATUS[e.code] ?? 400, e.code); throw e; }
  }
  take(user: JwtPayload | undefined, body: unknown) {
    return this.run(async () => {
      const by = adminOf(user, ADMIN_PERMISSIONS.edit);
      const raw = (body as { companyId?: unknown } | null)?.companyId;
      if (typeof raw !== 'number' || !COMPANY.test(String(raw))) throw fail(400, 'BAD_COMPANY');
      return this.snapshots.take(raw, by);
    });
  }
  pending(user: JwtPayload | undefined, company: unknown) {
    return this.run(async () => {
      adminOf(user, ADMIN_PERMISSIONS.edit);
      if (typeof company !== 'string' || !COMPANY.test(company)) throw fail(400, 'BAD_COMPANY');
      return this.snapshots.pending(Number(company));
    });
  }
  approve(user: JwtPayload | undefined, id: string) {
    return this.run(async () => {
      const by = adminOf(user, ADMIN_PERMISSIONS.publish);
      if (!ID.test(id)) throw new SnapshotError('NOT_FOUND');
      return this.snapshots.approve(Number(id), by);
    });
  }
}

@Injectable()
export class OrgChartAdminService {
  readonly admin: OrgChartAdmin;
  constructor(db: DatabaseService) { this.admin = new OrgChartAdmin(new OrgChartSnapshots(db)); }
}

@Controller('api/engine/org-charts/snapshots')
@UseGuards(AuthGuard)
export class OrgChartAdminController {
  constructor(private readonly svc: OrgChartAdminService) {}
  @Post()
  take(@Req() req: AuthenticatedRequest, @Body() body: unknown) { return this.svc.admin.take(req.authUser, body); }
  @Get()
  pending(@Req() req: AuthenticatedRequest, @Query('companyId') company: unknown) { return this.svc.admin.pending(req.authUser, company); }
  @Post(':id/approve')
  @HttpCode(200)
  approve(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.svc.admin.approve(req.authUser, id); }
}
