// Admin work on metadata versions over HTTP (F2-7): stage, publish, rollback, discard. Only admins (engine AdminVersions);
// the future screen editor (F6) goes through these routes. A refused or wrong request is an HTTP answer, never a 500.
import { HttpException } from '@nestjs/common';
import { ADMIN_PERMISSIONS, VersionError, isUiLocale } from '@dio-crm/engine';
import type { AdminVersions, VersionActor, WorkflowAdmin } from '@dio-crm/engine';
import type { Widening } from '@dio-crm/contracts/metadata';
import type { JwtPayload } from '../../security/security';

const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, BAD_STATE: 409, NO_PREVIOUS: 409, NO_PUBLISHED: 409, INVALID_METADATA: 422, INCOMPATIBLE: 422, BAD_ACKNOWLEDGEMENT: 400 };
export function versionHttp(error: unknown): unknown {
  if (!(error instanceof VersionError)) return error;
  const status = STATUS[error.code] ?? 400;
  return new HttpException({ statusCode: status, error: error.code, issues: error.issues, details: error.issues, ...(error.widenings.length ? { widenings: error.widenings } : {}) }, status);
}
const bad = (code: string) => new HttpException({ statusCode: 400, error: code, issues: [] }, 400);

export function versionActorOf(user: JwtPayload | undefined): VersionActor {
  if (!user || typeof user.publicId !== 'string' || !user.publicId) throw new VersionError('FORBIDDEN');
  return { userId: user.publicId, permissions: Array.isArray(user.permissions) ? [...user.permissions] : [] };
}

const ID = /^[1-9][0-9]{0,14}$/;
function idOf(raw: string): number { if (!ID.test(raw)) throw new VersionError('NOT_FOUND'); return Number(raw); }

function filesOf(body: unknown): { files: { path: string; content: string }[]; note?: string } {
  const b = body as { files?: unknown; note?: unknown } | null;
  if (!b || typeof b !== 'object' || !Array.isArray(b.files) || b.files.length === 0) throw bad('BAD_FILES');
  const files = b.files.map(f => {
    if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') throw bad('BAD_FILES');
    return { path: f.path, content: f.content };
  });
  if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 500)) throw bad('BAD_NOTE');
  return { files, ...(typeof b.note === 'string' ? { note: b.note } : {}) };
}

/** No body, an empty body, or exactly `{ acknowledged: [...] }`. The engine checks each entry's shape and that it matches. */
function acknowledgedOf(body: unknown): { acknowledged?: Widening[] } {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) throw new VersionError('BAD_ACKNOWLEDGEMENT');
  const keys = Object.keys(body);
  if (keys.length === 0) return {};
  const acknowledged = (body as { acknowledged?: unknown }).acknowledged;
  if (keys.length !== 1 || keys[0] !== 'acknowledged' || !Array.isArray(acknowledged)) throw new VersionError('BAD_ACKNOWLEDGEMENT');
  return { acknowledged: acknowledged as Widening[] };
}

export class MetadataAdmin {
  constructor(private readonly versions: AdminVersions, private readonly workflows?: WorkflowAdmin) {}
  private async run<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) { throw versionHttp(error); }
  }
  stage(user: JwtPayload | undefined, body: unknown) {
    // The permission is checked before the body is read: a non-admin learns nothing about what a valid body is.
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new VersionError('FORBIDDEN');
      const { files, note } = filesOf(body); return { id: await this.versions.stage(files, actor, note) }; });
  }
  /** `body.acknowledged`: the widenings of access this admin accepts, each exactly as the refusal listed it. */
  publish(user: JwtPayload | undefined, id: string, body?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      // The permission is checked before the body is read, like stage.
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.publish)) throw new VersionError('FORBIDDEN');
      const v = await this.versions.publish(idOf(id), actor, acknowledgedOf(body)); return { id: v.id, status: v.status }; });
  }
  rollback(user: JwtPayload | undefined) {
    return this.run(async () => { const v = await this.versions.rollback(versionActorOf(user)); return { id: v.id, status: v.status }; });
  }
  /** F4-4: the object's workflow map and what the editor may choose from (admins only). */
  workflow(user: JwtPayload | undefined, object: string, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.workflows) throw new VersionError('NOT_FOUND');
      return this.workflows.read(object, actor, isUiLocale(locale) ? locale : undefined); });
  }
  /** F4-4: stages the published files with only `body.workflow` as the object's workflow.json; load checks first (422). */
  stageWorkflow(user: JwtPayload | undefined, object: string, body: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit) || !this.workflows) throw new VersionError('FORBIDDEN');
      const b = body as { workflow?: unknown; note?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => k !== 'workflow' && k !== 'note')) throw bad('BAD_WORKFLOW');
      if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 500)) throw bad('BAD_NOTE');
      return { id: await this.workflows.stage(object, b.workflow, actor, typeof b.note === 'string' ? b.note : undefined) }; });
  }
  discard(user: JwtPayload | undefined, id: string) {
    return this.run(async () => { await this.versions.discard(idOf(id), versionActorOf(user)); return { id: Number(id), status: 'discarded' }; });
  }
}
