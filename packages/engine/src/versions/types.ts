// Metadata versions (F2-3): records, the storage port and the errors. No IO here; adapters implement the port.
import type { Issue, MetadataFile, Widening } from '@dio-crm/contracts/metadata';
import type { RuleIssue } from '../rules/check';

export type VersionStatus = 'staging' | 'published' | 'superseded' | 'rolled_back' | 'discarded';
export type VersionAction = 'stage' | 'publish' | 'supersede' | 'rollback' | 'restore' | 'discard';

export interface VersionRecord {
  id: number;
  status: VersionStatus;
  files: MetadataFile[];
  createdBy: string;
  createdAt: string;
  publishedAt?: string;
  /** The version that was published when this one was published; rollback returns to it. */
  previousId?: number;
  note?: string;
  /** F6-1: the version that was published when an editor staged this one. Publishing it refuses (STALE_BASE) once another
   * version has been published since, so an editor never silently drops what that publish changed. Absent: no such check. */
  baseId?: number;
}
export type NewVersion = Omit<VersionRecord, 'id'>;
/** F11-5: a version without its files, for the version list. */
export type VersionSummary = Omit<VersionRecord, 'files'>;

export interface VersionEvent {
  versionId: number; action: VersionAction; actor: string; at: string; fromVersionId?: number;
  /** Publish and rollback (F12-7): the widenings of access the publisher acknowledged (the audit trail of who accepted what). */
  acknowledged?: Widening[];
}

/** One transaction of the store. Every call of one service operation runs inside a single transaction. */
export interface VersionTx {
  /** The published version id, read with a lock that serialises every publish and rollback. */
  lockPointer(): Promise<number | undefined>;
  setPointer(id: number | undefined): Promise<void>;
  get(id: number): Promise<VersionRecord | undefined>;
  insert(version: NewVersion): Promise<number>;
  update(id: number, change: Partial<Pick<VersionRecord, 'status' | 'publishedAt' | 'previousId'>>): Promise<void>;
  addEvent(event: VersionEvent): Promise<void>;
  /** F11-5: up to `limit` versions without files, newest first, only those numbered below `before` when given. */
  list(limit: number, before?: number): Promise<VersionSummary[]>;
}
export interface VersionStore { transaction<T>(work: (tx: VersionTx) => Promise<T>): Promise<T> }

export type VersionErrorCode = 'NOT_FOUND' | 'BAD_STATE' | 'INVALID_METADATA' | 'INCOMPATIBLE' | 'NO_PREVIOUS' | 'NO_PUBLISHED' | 'FORBIDDEN' | 'BAD_ACKNOWLEDGEMENT' | 'STALE_BASE' | 'SCREEN_EDIT_NOT_ALLOWED' | 'RULE_EDIT_NOT_ALLOWED' | 'FIELD_EDIT_NOT_ALLOWED' | 'BAD_REQUEST';
export class VersionError extends Error {
  /** `widenings`: with INCOMPATIBLE, the widenings nobody acknowledged; with BAD_ACKNOWLEDGEMENT, the entries that match nothing. */
  constructor(readonly code: VersionErrorCode, readonly issues: (Issue | RuleIssue)[] = [], readonly widenings: Widening[] = []) { super(code); this.name = 'VersionError'; }
}
