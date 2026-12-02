// The user picker route (F10-3): GET /api/engine/users?q=. The checks are in engine-user-check.ts.
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { searchUsers } from './engine-user-check';

@Controller('api/engine/users')
@UseGuards(AuthGuard)
export class EngineUsersController {
  constructor(private readonly api: EngineApiService) {}

  @Get()
  async search(@Req() req: AuthenticatedRequest, @Query('q') q: unknown) {
    try { return await searchUsers(this.api.records.people, callerOf(req.authUser).companyId, q); } catch (error) { throw toHttp(error); }
  }
}
