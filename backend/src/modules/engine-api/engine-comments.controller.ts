// Routes of record comments (F15-2); the logic and every permission check are in engine-comments.ts.
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Req, UseGuards } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { EngineComments } from './engine-comments';

@Injectable()
export class EngineCommentsService {
  readonly comments: EngineComments;
  constructor(api: EngineApiService, db: DatabaseService) {
    this.comments = new EngineComments(api.records, db);
  }
}

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}

@Controller('api/engine/objects')
@UseGuards(AuthGuard)
export class EngineCommentsController {
  constructor(private readonly svc: EngineCommentsService) {}

  @Get(':object/records/:id/comments')
  list(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string) {
    return answer(() => this.svc.comments.list(callerOf(req.authUser), object, id));
  }

  @Post(':object/records/:id/comments')
  @HttpCode(201)
  add(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Body() body: unknown) {
    return answer(() => this.svc.comments.add(callerOf(req.authUser), object, id, body));
  }

  @Delete(':object/records/:id/comments/:commentId')
  @HttpCode(200)
  remove(@Req() req: AuthenticatedRequest, @Param('object') object: string, @Param('id') id: string, @Param('commentId') commentId: string) {
    return answer(() => this.svc.comments.remove(callerOf(req.authUser), object, id, commentId));
  }
}
