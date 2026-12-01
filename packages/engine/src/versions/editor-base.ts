// What the settings editors (F4 workflow, F6 screen) share: only admins with config.edit use them, and they stage on top of
// the published version, naming it as the version's base so a later publish over another publish is refused (STALE_BASE).
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { ADMIN_PERMISSIONS } from '../security/permissions';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';

export function needEdit(actor: VersionActor): string {
  if (!actor || typeof actor.userId !== 'string' || !actor.userId || !Array.isArray(actor.permissions) || !actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new VersionError('FORBIDDEN');
  return actor.userId;
}

export const canPublish = (actor: VersionActor) => actor.permissions.includes(ADMIN_PERMISSIONS.publish);

/** The published version's id and files; NO_PUBLISHED before the first publish. With `expected`, STALE_BASE when another
 * version has been published since the editor read it. */
export async function publishedBase(versions: MetadataVersions, expected?: unknown): Promise<{ id: number; files: MetadataFile[] }> {
  const v = await versions.published();
  if (!v) throw new VersionError('NO_PUBLISHED');
  if (expected !== undefined && expected !== v.id) throw new VersionError('STALE_BASE');
  return { id: v.id, files: v.files };
}
