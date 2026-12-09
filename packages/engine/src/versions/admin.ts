// Admin-only metadata versions (F2-7): staging, publishing, rolling back and discarding are admin work.
// Requirements: only the CRM admin customises screens; the server checks it, not only the screen.
// Publish and rollback need the platform-wide publish permission (ADMIN_PERMISSIONS.publish).
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { ADMIN_PERMISSIONS } from '../security/permissions';
import type { MetadataVersions, PublishOptions } from './service';
import { VersionError, VersionRecord } from './types';

/** `companyId` (F10-3): whose stored rows the field editor checks a type change against. */
/** `companyCode` (F13-3): the editor's company; a field the field editor adds is used by that company only. */
export interface VersionActor { userId: string; permissions: readonly string[]; companyId?: number; companyCode?: string }

function need(actor: VersionActor, permission: string): string {
  if (!actor || typeof actor.userId !== 'string' || !actor.userId || !Array.isArray(actor.permissions) || !actor.permissions.includes(permission)) {
    throw new VersionError('FORBIDDEN');
  }
  return actor.userId;
}

export class AdminVersions {
  constructor(private readonly versions: MetadataVersions) {}
  async stage(files: MetadataFile[], actor: VersionActor, note?: string): Promise<number> {
    return this.versions.stage(files, need(actor, ADMIN_PERMISSIONS.edit), note);
  }
  async discard(id: number, actor: VersionActor): Promise<void> { return this.versions.discard(id, need(actor, ADMIN_PERMISSIONS.edit)); }
  /** `options.acknowledged`: the widenings of access this admin accepts; the permission is checked before they are read. */
  async publish(id: number, actor: VersionActor, options: PublishOptions = {}): Promise<VersionRecord> {
    return this.versions.publish(id, need(actor, ADMIN_PERMISSIONS.publish), options);
  }
  /** `options.acknowledged` (F12-7): the widenings of access the version gone back to brings, as for publish. */
  async rollback(actor: VersionActor, options: PublishOptions = {}): Promise<VersionRecord> {
    return this.versions.rollback(need(actor, ADMIN_PERMISSIONS.publish), options);
  }
}
