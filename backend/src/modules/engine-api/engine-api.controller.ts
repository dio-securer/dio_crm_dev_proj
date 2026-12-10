// Routes of the automatic API (F2-4). Every route needs a signed-in user; row access is decided per row by the engine.
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { changeOwners } from './engine-owner';
import { lookupRecords } from './engine-lookup';

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}

@Controller('api/engine/objects')
@UseGuards(AuthGuard)
export class EngineApiController {
  constructor(private readonly api: EngineApiService) {}

  @Get(':object/ui')
  ui(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query('locale') locale: unknown) {
    return answer(() => this.api.records.ui(callerOf(req.authUser), object, locale));
  }

  @Get(':object/records')
  list(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query() query: Record<string, unknown>) {
    return answer(() => this.api.records.list(callerOf(req.authUser), object, query));
  }

  @Get(':object/counts')
  counts(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query() query: Record<string, unknown>) {
    return answer(() => this.api.records.counts(callerOf(req.authUser), object, query));
  }

  /** F11-2: up to 20 records by name (`q`), optionally under a reference (`ref.<field>=<id>`), for the pickers. */
  @Get(':object/lookup')
  lookup(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Query() query: Record<string, unknown>) {
    return answer(() => lookupRecords(this.api.records, callerOf(req.authUser), object, query));
  }

  /** F10-5: the owner of many records at once (all or none). Before `:id` so that `owner` is not read as an id. */
  @Post(':object/records/owner')
  @HttpCode(200)
  owner(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Body() body: unknown) {
    return answer(() => changeOwners(this.api.records, callerOf(req.authUser), object, body));
  }

  @Get(':object/records/:id')
  get(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.api.records.get(callerOf(req.authUser), object, id));
  }

  @Get(':object/records/:id/history')
  history(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.api.records.history(callerOf(req.authUser), object, id));
  }

  @Get(':object/records/:id/actions')
  available(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.api.records.available(callerOf(req.authUser), object, id));
  }

  @Post(':object/records/:id/actions/:action')
  action(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Param('action') action: string, @Body() body: unknown) {
    return answer(() => this.api.records.action(callerOf(req.authUser), object, id, action, body));
  }

  @Post(':object/records')
  create(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Body() body: unknown) {
    return answer(() => this.api.records.create(callerOf(req.authUser), object, body));
  }

  @Patch(':object/records/:id')
  update(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Body() body: unknown) {
    return answer(() => this.api.records.update(callerOf(req.authUser), object, id, body));
  }

  /** F16-4: the record's child rows of one `lines` table, saved together. */
  @Put(':object/records/:id/lines/:child')
  lines(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Param('child') child: string, @Body() body: unknown) {
    return answer(() => this.api.records.lines(callerOf(req.authUser), object, id, child, body));
  }

  @Delete(':object/records/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.api.records.remove(callerOf(req.authUser), object, id));
  }
}
