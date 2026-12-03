// The version screen's server side (F11-5): the list of versions, the comparison of two versions, and going back to a chosen
// version. Going back stages that version's files as a new version on top of the published one and publishes it, with the
// same load checks, comparison and acknowledgement of widened access as any publish. Listing and comparing are admin work
// (config.edit); going back is a publish (config.publish.scope). The one-step rollback stays as it is.
import { ADMIN_PERMISSIONS } from '../security/permissions';
import type { VersionActor } from './admin';
import { diffFiles } from './file-diff';
import type { FileDiff } from './file-diff';
import type { MetadataVersions, PublishOptions } from './service';
import { VersionError } from './types';
import type { VersionRecord, VersionSummary } from './types';

export const HISTORY_PAGE = 50;
export interface VersionPage { items: VersionSummary[]; publishedId?: number; canPublish: boolean; next?: number }

function need(actor: VersionActor, permission: string): string {
  if (!actor || typeof actor.userId !== 'string' || !actor.userId || !Array.isArray(actor.permissions) || !actor.permissions.includes(permission)) throw new VersionError('FORBIDDEN');
  return actor.userId;
}
const RESTORABLE = new Set(['superseded', 'rolled_back']);

export class VersionHistory {
  constructor(private readonly versions: MetadataVersions) {}

  /** Newest first, `limit` (1-100) at a time, before version `before` when given; `next` is the `before` of the next page. */
  async list(actor: VersionActor, limit = HISTORY_PAGE, before?: number): Promise<VersionPage> {
    need(actor, ADMIN_PERMISSIONS.edit);
    const items = await this.versions.list(limit + 1, before);
    const page = items.slice(0, limit);
    const published = await this.versions.published();
    return {
      items: page, ...(published ? { publishedId: published.id } : {}), canPublish: actor.permissions.includes(ADMIN_PERMISSIONS.publish),
      ...(items.length > limit ? { next: page[page.length - 1].id } : {}),
    };
  }

  /** The files that differ from version `from` to version `to`, with the lines added and removed. */
  async compare(actor: VersionActor, from: number, to: number): Promise<{ from: number; to: number; files: FileDiff[] }> {
    need(actor, ADMIN_PERMISSIONS.edit);
    // One after the other: on the server a request may run inside one database transaction, which takes one query at a
    // time (two at once failed and left the transaction open on the owner's PC, F11-7 browser check 2026-12-03).
    const a = await this.versions.version(from);
    const b = await this.versions.version(to);
    if (!a || !b) throw new VersionError('NOT_FOUND');
    return { from, to, files: diffFiles(a.files, b.files) };
  }

  /** Publishes a copy of version `id` (once published, then replaced or rolled back). A refused publish discards its copy. */
  async restore(actor: VersionActor, id: number, options: PublishOptions = {}): Promise<VersionRecord> {
    const who = need(actor, ADMIN_PERMISSIONS.publish);
    const target = await this.versions.version(id);
    if (!target) throw new VersionError('NOT_FOUND');
    if (!RESTORABLE.has(target.status)) throw new VersionError('BAD_STATE');
    const current = await this.versions.published();
    const copy = await this.versions.stage(target.files, who, `restore #${id}`, current?.id);
    try { return await this.versions.publish(copy, who, options); }
    catch (error) { await this.versions.discard(copy, who).catch(() => undefined); throw error; }
  }
}
