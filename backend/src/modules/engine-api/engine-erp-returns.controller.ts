// Routes of the account's ERP return slips (F15-6); the logic and every permission check are in engine-erp-returns.ts.
import { Controller, Get, HttpCode, Injectable, Param, Post, Req, UseGuards } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { EngineErpReturns } from './engine-erp-returns';

@Injectable()
export class EngineErpReturnsService {
  readonly returns: EngineErpReturns;
  constructor(api: EngineApiService, db: DatabaseService) {
    this.returns = new EngineErpReturns(api.records, db);
  }
}

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}

@Controller('api/engine/objects/account/records')
@UseGuards(AuthGuard)
export class EngineErpReturnsController {
  constructor(private readonly svc: EngineErpReturnsService) {}

  @Get(':id/erp-returns')
  list(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return answer(() => this.svc.returns.list(callerOf(req.authUser), id));
  }

  @Get(':id/erp-returns/:movNo')
  lines(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('movNo') movNo: string) {
    return answer(() => this.svc.returns.lines(callerOf(req.authUser), id, movNo));
  }

  @Post(':id/erp-returns/:movNo/link')
  @HttpCode(200)
  link(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('movNo') movNo: string) {
    return answer(() => this.svc.returns.link(callerOf(req.authUser), id, movNo));
  }
}
