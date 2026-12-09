// Admin work on metadata versions over HTTP (F2-7): stage, publish, rollback, discard. Only admins (engine AdminVersions);
// the future screen editor (F6) goes through these routes. A refused or wrong request is an HTTP answer, never a 500.
import { HttpException } from '@nestjs/common';
import { ADMIN_PERMISSIONS, FieldEditError, RuleEditError, ScreenEditError, VersionError, isUiLocale } from '@dio-crm/engine';
import type { AdminVersions, FieldAdmin, RuleAdmin, ScreenAdmin, VersionActor, WorkflowAdmin } from '@dio-crm/engine';
import type { Widening } from '@dio-crm/contracts/metadata';
import type { JwtPayload } from '../../security/security';

const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, BAD_STATE: 409, NO_PREVIOUS: 409, NO_PUBLISHED: 409, INVALID_METADATA: 422, INCOMPATIBLE: 422, BAD_ACKNOWLEDGEMENT: 400, STALE_BASE: 409, SCREEN_EDIT_NOT_ALLOWED: 422, RULE_EDIT_NOT_ALLOWED: 422, FIELD_EDIT_NOT_ALLOWED: 422, BAD_REQUEST: 400 };
export function versionHttp(error: unknown): unknown {
  if (!(error instanceof VersionError)) return error;
  const status = STATUS[error.code] ?? 400;
  // F6-1 / F7-4 / F8-2: a refused screen, rule or field edit lists its refusals (path, reason) as the details instead of load-check issues.
  const details = error instanceof ScreenEditError || error instanceof RuleEditError || error instanceof FieldEditError ? error.refusals : error.issues;
  return new HttpException({ statusCode: status, error: error.code, issues: error.issues, details, ...(error.widenings.length ? { widenings: error.widenings } : {}) }, status);
}
const bad = (code: string) => new HttpException({ statusCode: 400, error: code, issues: [] }, 400);

export function versionActorOf(user: JwtPayload | undefined): VersionActor {
  if (!user || typeof user.publicId !== 'string' || !user.publicId) throw new VersionError('FORBIDDEN');
  return { userId: user.publicId, permissions: Array.isArray(user.permissions) ? [...user.permissions] : [], ...(Number.isInteger(user.companyId) ? { companyId: user.companyId } : {}),
    ...(typeof user.companyCode === 'string' && user.companyCode ? { companyCode: user.companyCode } : {}) };
}

const ID = /^[1-9][0-9]{0,14}$/;
function idOf(raw: string): number { if (!ID.test(raw)) throw new VersionError('NOT_FOUND'); return Number(raw); }
/** The published version an editor read (F6-1): a positive integer, or absent where the route allows that (workflow). */
function baseOf(raw: unknown, required: boolean): number | undefined {
  if (raw === undefined && !required) return undefined;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) throw bad('BAD_BASE_VERSION');
  return raw;
}
function noteOf(raw: unknown): string | undefined {
  if (raw !== undefined && (typeof raw !== 'string' || raw.length > 500)) throw bad('BAD_NOTE');
  return typeof raw === 'string' ? raw : undefined;
}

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
export function acknowledgedOf(body: unknown): { acknowledged?: Widening[] } {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) throw new VersionError('BAD_ACKNOWLEDGEMENT');
  const keys = Object.keys(body);
  if (keys.length === 0) return {};
  const acknowledged = (body as { acknowledged?: unknown }).acknowledged;
  if (keys.length !== 1 || keys[0] !== 'acknowledged' || !Array.isArray(acknowledged)) throw new VersionError('BAD_ACKNOWLEDGEMENT');
  return { acknowledged: acknowledged as Widening[] };
}

export class MetadataAdmin {
  constructor(private readonly versions: AdminVersions, private readonly workflows?: WorkflowAdmin, private readonly screens?: ScreenAdmin, private readonly rules?: RuleAdmin, private readonly fields?: FieldAdmin) {}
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
  /** F12-7: `body.acknowledged` as for publish: a rollback that widens access is refused without it. */
  rollback(user: JwtPayload | undefined, body?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.publish)) throw new VersionError('FORBIDDEN');
      const v = await this.versions.rollback(actor, acknowledgedOf(body)); return { id: v.id, status: v.status }; });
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
      const b = body as { workflow?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => k !== 'workflow' && k !== 'note' && k !== 'baseVersionId')) throw bad('BAD_WORKFLOW');
      return { id: await this.workflows.stage(object, b.workflow, actor, noteOf(b.note), baseOf(b.baseVersionId, false)) }; });
  }
  /** F6-4: the objects, screens and workflows the editors can open (admins only). */
  editorIndex(user: JwtPayload | undefined, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.screens) throw new VersionError('NOT_FOUND');
      return this.screens.index(actor, isUiLocale(locale) ? locale : undefined); });
  }
  /** F6-1: one screen of the object, the UI model for the preview and the published version id (admins only). */
  screen(user: JwtPayload | undefined, object: string, screen: string, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.screens) throw new VersionError('NOT_FOUND');
      return this.screens.read(object, screen, actor, isUiLocale(locale) ? locale : undefined); });
  }
  /** F6-1: stages the edited screen (placement only; new titles in both languages). 409 STALE_BASE, 422 refusals or load checks. */
  stageScreen(user: JwtPayload | undefined, object: string, screen: string, body: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit) || !this.screens) throw new VersionError('FORBIDDEN');
      const b = body as { screen?: unknown; newLabels?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['screen', 'newLabels', 'note', 'baseVersionId'].includes(k))) throw bad('BAD_SCREEN');
      const input = { screen: b.screen, newLabels: b.newLabels, baseVersionId: baseOf(b.baseVersionId, true)!, note: noteOf(b.note) };
      return { id: await this.screens.stage(object, screen, input, actor) }; });
  }
  /** F6-1: the files of a version that the screen edit changed, to put in the repository by a PR. */
  screenFiles(user: JwtPayload | undefined, object: string, screen: string, id: string) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.screens) throw new VersionError('NOT_FOUND');
      return { files: await this.screens.changedFiles(object, screen, idOf(id), actor) }; });
  }
  /** F7-4: the object's rules with the fields, actions and messages the rule editor needs (admins only). */
  rulesOf(user: JwtPayload | undefined, object: string, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.rules) throw new VersionError('NOT_FOUND');
      return this.rules.read(object, actor, isUiLocale(locale) ? locale : undefined); });
  }
  /** F7-4: stages the object's rules and their messages. 409 STALE_BASE, 422 refusals or load checks (tighten only, E01-E04). */
  stageRules(user: JwtPayload | undefined, object: string, body: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit) || !this.rules) throw new VersionError('FORBIDDEN');
      const b = body as { rules?: unknown; messages?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['rules', 'messages', 'note', 'baseVersionId'].includes(k))) throw bad('BAD_RULES');
      return { id: await this.rules.stage(object, { rules: b.rules, messages: b.messages, baseVersionId: baseOf(b.baseVersionId, true)!, note: noteOf(b.note) }, actor) }; });
  }
  /** F7-4: the files of a version that the rule edit changed (a removed rules.json comes with content null). */
  ruleFiles(user: JwtPayload | undefined, object: string, id: string) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.rules) throw new VersionError('NOT_FOUND');
      return { files: await this.rules.changedFiles(object, idOf(id), actor) }; });
  }
  /** F8-2: the objects the field editor can open (admins only). */
  fieldObjects(user: JwtPayload | undefined, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.fields) throw new VersionError('NOT_FOUND');
      return { objects: await this.fields.objects(actor, isUiLocale(locale) ? locale : undefined) }; });
  }
  /** F8-2: the object's fields with labels, choices, uses and screens (admins only). */
  fieldsOf(user: JwtPayload | undefined, object: string, locale?: unknown) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.fields) throw new VersionError('NOT_FOUND');
      return this.fields.read(object, actor, isUiLocale(locale) ? locale : undefined); });
  }
  /** F8-2: stages a field change list. 409 STALE_BASE, 422 refusals, load checks or the comparison with the published version. */
  stageFields(user: JwtPayload | undefined, object: string, body: unknown) {
    return this.run(async () => { const actor = versionActorOf(user);
      if (!actor.permissions.includes(ADMIN_PERMISSIONS.edit) || !this.fields) throw new VersionError('FORBIDDEN');
      const b = body as { changes?: unknown; note?: unknown; baseVersionId?: unknown } | null;
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['changes', 'note', 'baseVersionId'].includes(k))) throw bad('BAD_FIELDS');
      return this.fields.stage(object, { changes: b.changes, baseVersionId: baseOf(b.baseVersionId, true)!, note: noteOf(b.note) }, actor); });
  }
  /** F8-2: the files of a version that the field edit changed. */
  fieldFiles(user: JwtPayload | undefined, object: string, id: string) {
    return this.run(async () => { const actor = versionActorOf(user); if (!this.fields) throw new VersionError('NOT_FOUND');
      return { files: await this.fields.changedFiles(object, idOf(id), actor) }; });
  }
  discard(user: JwtPayload | undefined, id: string) {
    return this.run(async () => { await this.versions.discard(idOf(id), versionActorOf(user)); return { id: Number(id), status: 'discarded' }; });
  }
}
