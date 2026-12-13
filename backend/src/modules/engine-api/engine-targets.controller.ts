// Route of the home screen's targets and results (F17-3); the logic and every permission check are in engine-targets.ts.
import { Controller, Get, Injectable, Query, Req, UseGuards } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { EngineTargets } from './engine-targets';

@Injectable()
export class EngineTargetsService {
  readonly targets: EngineTargets;
  constructor(api: EngineApiService, db: DatabaseService) {
    this.targets = new EngineTargets(api.records, db);
  }
}

@Controller('api/engine/targets')
@UseGuards(AuthGuard)
export class EngineTargetsController {
  constructor(private readonly svc: EngineTargetsService) {}

  @Get('summary')
  async summary(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    try { return await this.svc.targets.summary(callerOf(req.authUser), query); } catch (error) { throw toHttp(error); }
  }
}
