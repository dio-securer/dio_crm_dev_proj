// Routes of in-app notifications (F5-4): my list, my unread count, read marks, and the approval/notification screen texts.
// Signed-in users only; each reader sees only their own notifications whose record they can read now (engine-notifications.ts).
import { Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import { myMenu } from './engine-menu';
import { inboxTexts, markAllNotificationsRead, markNotificationRead, myNotifications, unreadCount } from './engine-notifications';

async function answer<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw toHttp(error); }
}

@Controller('api/engine')
@UseGuards(AuthGuard)
export class EngineNotificationsController {
  constructor(private readonly api: EngineApiService) {}

  @Get('notifications')
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return answer(() => myNotifications(this.api.records, callerOf(req.authUser), query));
  }

  @Get('notifications/count')
  count(@Req() req: AuthenticatedRequest) {
    return answer(() => unreadCount(this.api.records, callerOf(req.authUser)));
  }

  @Post('notifications/read-all')
  readAll(@Req() req: AuthenticatedRequest) {
    return answer(() => markAllNotificationsRead(this.api.records, callerOf(req.authUser)));
  }

  @Post('notifications/:id/read')
  read(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return answer(() => markNotificationRead(this.api.records, callerOf(req.authUser), id));
  }

  /** F12-2: my menu in one locale (asked again when the locale changes, so the names change at once). */
  @Get('menu')
  menu(@Req() req: AuthenticatedRequest, @Query('locale') locale: unknown) {
    return answer(() => myMenu(this.api.records, callerOf(req.authUser), locale));
  }

  @Get('inbox/ui')
  ui(@Query() query: Record<string, unknown>) {
    return answer(() => inboxTexts(this.api.records, query));
  }
}
