// Routes of approval (F5-3): a record's approvals, my approval box, one request, and the three decisions. Signed-in users
// only; who may see or decide what is checked per request (engine-approval-decide.ts, engine-approval-read.ts).
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { decideApproval } from './engine-approval-decide';
import { approvalBox, oneApproval, recordApprovals } from './engine-approval-read';

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}

@Controller('api/engine')
@UseGuards(AuthGuard)
export class EngineApprovalsController {
  constructor(private readonly api: EngineApiService) {}

  @Get('objects/:object/records/:id/approvals')
  forRecord(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => recordApprovals(this.api.records, callerOf(req.authUser), object, id));
  }

  @Get('approvals')
  box(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return answer(() => approvalBox(this.api.records, callerOf(req.authUser), query));
  }

  @Get('approvals/:requestId')
  one(@Req() req: AuthenticatedRequest, @Param('requestId') id: string) {
    return answer(() => oneApproval(this.api.records, callerOf(req.authUser), id));
  }

  @Post('approvals/:requestId/approve')
  approve(@Req() req: AuthenticatedRequest, @Param('requestId') id: string, @Body() body: unknown) {
    return answer(() => decideApproval(this.api.records, callerOf(req.authUser), id, 'approve', body));
  }

  @Post('approvals/:requestId/reject')
  reject(@Req() req: AuthenticatedRequest, @Param('requestId') id: string, @Body() body: unknown) {
    return answer(() => decideApproval(this.api.records, callerOf(req.authUser), id, 'reject', body));
  }

  @Post('approvals/:requestId/cancel')
  cancel(@Req() req: AuthenticatedRequest, @Param('requestId') id: string, @Body() body: unknown) {
    return answer(() => decideApproval(this.api.records, callerOf(req.authUser), id, 'cancel', body));
  }
}
