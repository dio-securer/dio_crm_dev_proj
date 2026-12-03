// MetadataVersions: staging -> publish -> rollback over a VersionStore. Publish checks the metadata and its
// backward compatibility with the published version (diffBundles). A widening of access (D05, D07, D08) is refused unless
// the publisher acknowledges exactly that widening; nothing else that breaks compatibility can be acknowledged.
import { bundleFromFiles, diffBundles, parseWidenings, wideningKey, wideningOf } from '@dio-crm/contracts/metadata';
import type { Issue, MetadataBundle, MetadataFile, Widening } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import { nextStatus } from './transitions';
import { VersionError, VersionRecord, VersionStore, VersionSummary, VersionTx } from './types';

export type Clock = () => string;

async function must(tx: VersionTx, id: number): Promise<VersionRecord> {
  const v = await tx.get(id);
  if (!v) throw new VersionError('NOT_FOUND');
  return v;
}

export interface PublishOptions { acknowledged?: Widening[] }

/** The errors that remain after the acknowledged widenings are taken out. Every acknowledged entry must match one issue. */
function unacknowledged(errors: Issue[], head: MetadataBundle, acknowledged: Widening[]): { errors: Issue[]; open: Widening[] } {
  const left = new Map(acknowledged.map(w => [wideningKey(w), w]));
  if (left.size !== acknowledged.length) throw new VersionError('BAD_ACKNOWLEDGEMENT', [], acknowledged);
  const rest: Issue[] = [], open: Widening[] = [];
  for (const issue of errors) {
    const w = wideningOf(issue, head);
    if (w && left.delete(wideningKey(w))) continue;
    rest.push(issue);
    if (w) open.push(w);
  }
  // An entry that matches nothing is refused even when the publish would otherwise pass: nobody acknowledges more than what changes.
  if (left.size) throw new VersionError('BAD_ACKNOWLEDGEMENT', rest, [...left.values()]);
  return { errors: rest, open };
}

export class MetadataVersions {
  constructor(private readonly store: VersionStore, private readonly clock: Clock = () => new Date().toISOString()) {}

  /** `baseId` (F6-1): the published version the staged files were made from; publish refuses once the pointer has moved. */
  stage(files: MetadataFile[], actor: string, note?: string, baseId?: number): Promise<number> {
    return this.store.transaction(async tx => {
      const at = this.clock();
      const id = await tx.insert({ status: 'staging', files: files.map(f => ({ path: f.path, content: f.content })), createdBy: actor, createdAt: at, ...(note ? { note } : {}), ...(baseId !== undefined ? { baseId } : {}) });
      await tx.addEvent({ versionId: id, action: 'stage', actor, at });
      return id;
    });
  }

  discard(id: number, actor: string): Promise<void> {
    return this.store.transaction(async tx => {
      await tx.lockPointer();
      const v = await must(tx, id);
      await tx.update(id, { status: nextStatus('discard', v.status) });
      await tx.addEvent({ versionId: id, action: 'discard', actor, at: this.clock() });
    });
  }

  publish(id: number, actor: string, options: PublishOptions = {}): Promise<VersionRecord> {
    const acknowledged = options.acknowledged === undefined ? [] : parseWidenings(options.acknowledged);
    if (!acknowledged) return Promise.reject(new VersionError('BAD_ACKNOWLEDGEMENT'));
    return this.store.transaction(async tx => {
      const currentId = await tx.lockPointer();
      const v = await must(tx, id);
      const status = nextStatus('publish', v.status);
      if (v.baseId !== undefined && v.baseId !== currentId) throw new VersionError('STALE_BASE');
      const loaded = loadRuntimeModel(v.files);
      if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
      const at = this.clock();
      if (currentId !== undefined) {
        const current = await must(tx, currentId);
        const base = bundleFromFiles(current.files).bundle;
        const { errors, open } = unacknowledged(diffBundles(base, loaded.model.bundle).filter(i => i.severity === 'error'), loaded.model.bundle, acknowledged);
        if (errors.length) throw new VersionError('INCOMPATIBLE', errors, open);
        await tx.update(currentId, { status: nextStatus('supersede', current.status) });
        await tx.addEvent({ versionId: currentId, action: 'supersede', actor, at });
      } else if (acknowledged.length) throw new VersionError('BAD_ACKNOWLEDGEMENT', [], acknowledged);
      await tx.update(id, { status, publishedAt: at, previousId: currentId });
      await tx.setPointer(id);
      await tx.addEvent({ versionId: id, action: 'publish', actor, at, fromVersionId: currentId, ...(acknowledged.length ? { acknowledged } : {}) });
      return must(tx, id);
    });
  }

  /** Back to the version that was published before the current one. That version passed its checks when it was published,
   * so going back may break compatibility (that is what a rollback is for); but a widening of access is checked again (F12-7):
   * when the version gone back to grants more than the current one, the publisher acknowledges exactly those widenings. */
  rollback(actor: string, options: PublishOptions = {}): Promise<VersionRecord> {
    const acknowledged = options.acknowledged === undefined ? [] : parseWidenings(options.acknowledged);
    if (!acknowledged) return Promise.reject(new VersionError('BAD_ACKNOWLEDGEMENT'));
    return this.store.transaction(async tx => {
      const currentId = await tx.lockPointer();
      if (currentId === undefined) throw new VersionError('NO_PUBLISHED');
      const current = await must(tx, currentId);
      if (current.previousId === undefined) throw new VersionError('NO_PREVIOUS');
      const target = await must(tx, current.previousId);
      const head = bundleFromFiles(target.files).bundle;
      if (!head) throw new VersionError('INVALID_METADATA');
      const widenings = diffBundles(bundleFromFiles(current.files).bundle, head).filter(i => i.severity === 'error' && wideningOf(i, head));
      const { errors, open } = unacknowledged(widenings, head, acknowledged);
      if (errors.length) throw new VersionError('INCOMPATIBLE', errors, open);
      const at = this.clock();
      await tx.update(currentId, { status: nextStatus('rollback', current.status) });
      await tx.update(target.id, { status: nextStatus('restore', target.status) });
      await tx.setPointer(target.id);
      await tx.addEvent({ versionId: currentId, action: 'rollback', actor, at, ...(acknowledged.length ? { acknowledged } : {}) });
      await tx.addEvent({ versionId: target.id, action: 'restore', actor, at, fromVersionId: currentId });
      return must(tx, target.id);
    });
  }

  /** One version by id (any status), or undefined. */
  version(id: number): Promise<VersionRecord | undefined> {
    return this.store.transaction(tx => tx.get(id));
  }

  /** F11-5: up to `limit` versions without their files, newest first, below version `before` when given. */
  list(limit: number, before?: number): Promise<VersionSummary[]> {
    return this.store.transaction(tx => tx.list(limit, before));
  }

  /** The published version, or undefined before the first publish. */
  published(): Promise<VersionRecord | undefined> {
    return this.store.transaction(async tx => {
      const id = await tx.lockPointer();
      return id === undefined ? undefined : tx.get(id);
    });
  }
}
