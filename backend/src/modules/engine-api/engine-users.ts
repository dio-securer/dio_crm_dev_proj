// The user picker (F10-3, docs/framework/design/F10-lead.md §4): active users of the caller's company by name, and the
// check that a `format: user` value names one of them. Names only (no login, mail or phone), at most 20 per answer.
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { RecordError, RecordValue, RuntimeModel } from '@dio-crm/engine';
import { AuthenticatedRequest, AuthGuard } from '../../security/security';
import { callerOf } from './actor';
import { EngineApiService, toHttp } from './engine-api.service';
import type { PeopleSource, PersonHit } from '../../database/crm-people';
import { EngineApiError } from './engine-records';

export const MAX_USERS = 20;
const MAX_TEXT = 50;

export async function searchUsers(people: PeopleSource | undefined, companyId: number, q: unknown): Promise<{ items: PersonHit[] }> {
  if (!people?.search) throw new EngineApiError(503, 'USERS_UNAVAILABLE');
  const text = typeof q === 'string' ? q.trim().slice(0, MAX_TEXT) : '';
  return { items: await people.search(companyId, text, MAX_USERS) };
}

/** 400 INVALID_RECORD (USER_NOT_FOUND) for each `format: user` value written that is not an active user of the company. */
export async function confirmUsers(people: PeopleSource | undefined, model: RuntimeModel, objectKey: string, companyId: number, values: Record<string, RecordValue>): Promise<void> {
  const written = Object.entries(values).filter(([key, v]) => typeof v === 'string' && v !== '' && model.field(objectKey, key)?.format === 'user');
  if (!written.length) return;
  if (!people?.active) throw new EngineApiError(503, 'USERS_UNAVAILABLE');
  const found = await people.active(companyId, written.map(([, v]) => String(v)));
  const errors: RecordError[] = written.filter(([, v]) => !found.has(String(v).trim().toUpperCase())).map(([key]) => ({ code: 'USER_NOT_FOUND', field: key }));
  if (errors.length) throw new EngineApiError(400, 'INVALID_RECORD', errors);
}

@Controller('api/engine/users')
@UseGuards(AuthGuard)
export class EngineUsersController {
  constructor(private readonly api: EngineApiService) {}

  @Get()
  async search(@Req() req: AuthenticatedRequest, @Query('q') q: unknown) {
    try { return await searchUsers(this.api.records.people, callerOf(req.authUser).companyId, q); } catch (error) { throw toHttp(error); }
  }
}
