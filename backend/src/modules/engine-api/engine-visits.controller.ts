// Routes of the visit statistics (F17-4); the logic and every permission check are in engine-visits.ts.
import { Controller, Get, Injectable, Param, Query, Req, UseGuards } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { EngineVisits } from './engine-visits';

@Injectable()
export class EngineVisitsService {
  readonly visits: EngineVisits;
  constructor(api: EngineApiService, db: DatabaseService) {
    this.visits = new EngineVisits(api.records, db);
  }
}

@Controller('api/engine/visits')
@UseGuards(AuthGuard)
export class EngineVisitsController {
  constructor(private readonly svc: EngineVisitsService) {}

  @Get('stats')
  async stats(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    try { return await this.svc.visits.stats(callerOf(req.authUser), query); } catch (error) { throw toHttp(error); }
  }

  @Get('idle')
  async idle(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    try { return await this.svc.visits.idle(callerOf(req.authUser), query); } catch (error) { throw toHttp(error); }
  }

  @Get('accounts/:id/monthly')
  async monthly(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    try { return await this.svc.visits.monthly(callerOf(req.authUser), id); } catch (error) { throw toHttp(error); }
  }
}
