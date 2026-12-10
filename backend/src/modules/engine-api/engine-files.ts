// Files attached to engine records (F14-5, docs/framework/design/F14-definition.md, decisions 5-7). The record decides:
// who can read it lists and downloads, who can edit it uploads, the uploader (with edit) or a holder of the delete grant
// deletes; nothing is changed while the record waits for approval. Outside the record's access everything answers
// "not found". Names, types and contents follow the engine's file rules; the storage key is made here, never taken.
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Readable } from 'node:stream';
import { canObject, cleanFileName, FILE_EXTENSIONS, contentTypeOf, extensionOf, headMatches, matchesPredicate, storageKey } from '@dio-crm/engine';
import type { ObjectAction } from '@dio-crm/engine';
import { assertStillPublished, StaleVersionError } from '../../database/crm-meta-published';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { tableOf } from '../../database/crm-obj-names';
import { recordTx } from '../../database/crm-obj-store';
import { RecordFiles } from '../../database/crm-record-files';
import type { RecordFile, RecordFileEvent } from '../../database/crm-record-files';
import type { FileStorage } from '../../integration/file-storage/file-storage';
import { assertNotPending } from './engine-approval-request';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export interface FileLimits { maxBytes: number; maxPerRecord: number; dailyBytes: number }
/** What the upload step received (a temporary file, already cut at maxBytes); the caller deletes `path` afterwards. */
export interface ReceivedFile { path: string; name: string; size: number; sha256: string; head: Uint8Array }
export interface FileView { id: string; name: string; size: number; contentType: string; uploadedAt: string; uploadedBy: string; canDelete: boolean; kind?: string; supersededAt?: string }
export const EVENTS_LIMIT = 100;
const ID = /^[1-9][0-9]{0,14}$/;

/** F15-4: `previous` = replaced versions ("latest" mode), `kinds` = live current files per kind, `canShare` = the record allows sharing. */
export interface FileListView { enabled: boolean; canUpload: boolean; accept: string[]; maxBytes: number; items: FileView[]; previous?: FileView[]; kinds?: Record<string, number>; canShare: boolean }

export class EngineFiles {
  constructor(private readonly records: EngineRecords, private readonly db: MetaTransactional, private readonly storage: FileStorage,
    private readonly limits: FileLimits, private readonly rows = new RecordFiles()) {}

  /** The record (inside the caller's access) and what the caller may do with its files. */
  private async open(caller: Caller, objectKey: string, rawId: string) {
    if (!ID.test(rawId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const id = Number(rawId);
    const opened = await this.records.open(caller, objectKey);
    const found = await this.records.store.get(opened.shape, opened.scope, opened.predicate, id);
    if (!found || !matchesPredicate(opened.predicate, found.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const grants = opened.caller.actor.grants, key = opened.shape.key;
    const may = (a: ObjectAction) => !grants || canObject(grants, key, a);
    const setting = opened.current.model.object(key)?.object.files, enabled = setting?.enabled === true;
    const off = setting?.shareOffWhen, held = off ? found.values[opened.current.model.field(key, off.field)?.key ?? off.field] : undefined;
    const canShare = !(off && typeof held === 'string' && off.values.includes(held));
    // F15-3: uploads and deletes need the row inside the write rules; a read-only row only lists and downloads.
    const writable = matchesPredicate(opened.writePredicate, found.values);
    return { ...opened, id, table: tableOf(opened.shape), enabled, setting, canShare, edit: writable && may('edit'), del: writable && may('delete'), user: opened.caller.actor.userId };
  }
  private view(o: { edit: boolean; del: boolean; user: string; enabled: boolean }, f: RecordFile): FileView {
    return { id: f.id, name: f.name, size: f.size, contentType: f.contentType, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy,
      canDelete: o.enabled && ((o.edit && f.uploadedBy === o.user) || o.del), ...(f.kind ? { kind: f.kind } : {}), ...(f.supersededAt ? { supersededAt: f.supersededAt } : {}) };
  }
  /** One write transaction on the locked record: still published, still inside access, not waiting for approval. */
  private write<T>(o: Awaited<ReturnType<EngineFiles['open']>>, at: Date, work: (query: Parameters<Parameters<MetaTransactional['transaction']>[0]>[0]) => Promise<T>) {
    return this.db.transaction(async query => {
      if (o.current.check) await assertStillPublished(query, o.current.check, 'shared');
      const tx = recordTx(query, at);
      const row = await tx.getForUpdate(o.shape, o.scope, o.writePredicate, o.id);
      if (!row || !matchesPredicate(o.writePredicate, row.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
      await assertNotPending(o.shape, o.scope, tx, o.id);
      return work(query);
    }).catch(error => { throw error instanceof StaleVersionError ? new EngineApiError(503, 'PUBLISHED_METADATA_CHANGED') : error; });
  }

  async list(caller: Caller, objectKey: string, rawId: string): Promise<FileListView> {
    const o = await this.open(caller, objectKey, rawId);
    const all = (await this.db.transaction(q => this.rows.list(q, o.scope.companyId, o.table, o.id))).map(f => this.view(o, f));
    const items = all.filter(f => !f.supersededAt), previous = all.filter(f => f.supersededAt);
    const kinds = o.setting?.kinds ? items.reduce<Record<string, number>>((n, f) => (f.kind ? { ...n, [f.kind]: (n[f.kind] ?? 0) + 1 } : n), {}) : undefined;
    return { enabled: o.enabled, canUpload: o.enabled && o.edit, accept: [...FILE_EXTENSIONS], maxBytes: this.limits.maxBytes, items,
      ...(previous.length ? { previous } : {}), ...(kinds ? { kinds } : {}), canShare: o.canShare };
  }

  async upload(caller: Caller, objectKey: string, rawId: string, received: ReceivedFile, rawKind?: string): Promise<FileView> {
    const o = await this.open(caller, objectKey, rawId);
    if (!o.enabled) throw new EngineApiError(409, 'FILES_OFF');
    if (!o.edit) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
    const kind = this.kindOf(o, rawKind);
    const name = cleanFileName(received.name);
    if (!name) throw new EngineApiError(400, 'FILE_NAME');
    const ext = extensionOf(name);
    if (!ext) throw new EngineApiError(400, 'FILE_TYPE');
    if (received.size > this.limits.maxBytes) throw new EngineApiError(413, 'FILE_TOO_LARGE');
    if (received.size < 1 || !headMatches(ext, received.head)) throw new EngineApiError(400, 'FILE_CONTENT');
    const at = this.records.now();
    const key = storageKey(caller.companyCode ?? `c${o.scope.companyId}`, o.shape.key, at, crypto.randomUUID());
    await this.storage.put(key, fs.createReadStream(received.path));
    try {
      const made = await this.write(o, at, async query => {
        if (await this.rows.liveCount(query, o.scope.companyId, o.table, o.id) >= this.limits.maxPerRecord) throw new EngineApiError(409, 'FILE_LIMIT');
        const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
        if (await this.rows.bytesSince(query, o.scope.companyId, o.user, day) + received.size > this.limits.dailyBytes) throw new EngineApiError(429, 'FILE_DAILY_LIMIT');
        if (o.setting?.mode === 'latest') await this.rows.supersede(query, o.scope.companyId, o.table, o.id, kind ?? null, at);
        return this.rows.insert(query, { companyId: o.scope.companyId, actor: o.user },
          { recordTable: o.table, recordId: o.id, name, extension: ext, contentType: contentTypeOf(ext), size: received.size, sha256: received.sha256, storageKey: key, kind }, at);
      });
      this.cleanUpUnlessCommitted(key);
      return this.view(o, made);
    } catch (error) {
      await this.storage.remove(key).catch(() => undefined);
      throw error;
    }
  }
  /** F15-4: with `kinds`, each upload names an active code of the group; without, no kind is taken. */
  private kindOf(o: Awaited<ReturnType<EngineFiles['open']>>, raw?: string): string | undefined {
    const group = o.setting?.kinds;
    if (!group) { if (raw) throw new EngineApiError(400, 'FILE_KIND'); return undefined; }
    if (!raw || !o.current.model.codeValues(group).some(c => c.active && c.code === raw)) throw new EngineApiError(400, 'FILE_KIND');
    return raw;
  }
  /** F15-4: a phone shares the file it downloaded; the event is kept like a download. Records under shareOffWhen refuse. */
  async share(caller: Caller, objectKey: string, rawId: string, fileId: string): Promise<{ id: string; shared: true }> {
    const o = await this.open(caller, objectKey, rawId);
    const file = await this.db.transaction(q => this.rows.get(q, o.scope.companyId, o.table, o.id, fileId));
    if (!file) throw new EngineApiError(404, 'FILE_NOT_FOUND');
    if (!o.canShare) throw new EngineApiError(409, 'FILE_SHARE_OFF');
    await this.db.transaction(q => this.rows.event(q, { companyId: o.scope.companyId, actor: o.user }, file.id, 'SHARE', this.records.now()));
    return { id: file.id, shared: true };
  }

  /** Inside a request-wide transaction the commit comes later: the bytes go again if it does not happen. */
  private cleanUpUnlessCommitted(key: string) {
    const db = this.db as MetaTransactional & { hasActiveTransaction?(): boolean; afterTransaction?(cb: (committed: boolean) => Promise<void>): void };
    if (db.hasActiveTransaction?.() && db.afterTransaction) db.afterTransaction(async committed => { if (!committed) await this.storage.remove(key).catch(() => undefined); });
  }

  /** Downloads are allowed while files are switched off: they are business records. The event is written first. */
  async download(caller: Caller, objectKey: string, rawId: string, fileId: string): Promise<{ file: RecordFile; stream: Readable }> {
    const o = await this.open(caller, objectKey, rawId);
    const file = await this.db.transaction(async q => {
      const f = await this.rows.get(q, o.scope.companyId, o.table, o.id, fileId);
      if (f) await this.rows.event(q, { companyId: o.scope.companyId, actor: o.user }, f.id, 'DOWNLOAD', this.records.now());
      return f;
    });
    if (!file) throw new EngineApiError(404, 'FILE_NOT_FOUND');
    try { return { file, stream: await this.storage.open(file.storageKey) }; } catch { throw new EngineApiError(503, 'FILE_UNAVAILABLE'); }
  }

  async remove(caller: Caller, objectKey: string, rawId: string, fileId: string): Promise<{ id: string; deleted: true }> {
    const o = await this.open(caller, objectKey, rawId);
    const file = await this.db.transaction(q => this.rows.get(q, o.scope.companyId, o.table, o.id, fileId));
    if (!file) throw new EngineApiError(404, 'FILE_NOT_FOUND');
    if (!o.enabled) throw new EngineApiError(409, 'FILES_OFF');
    if (!this.view(o, file).canDelete) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
    await this.write(o, this.records.now(), q => this.rows.markDeleted(q, { companyId: o.scope.companyId, actor: o.user }, file.id, this.records.now()));
    return { id: file.id, deleted: true };
  }

  /** The record's file events, newest first; for those who may edit the record. */
  async events(caller: Caller, objectKey: string, rawId: string): Promise<{ items: RecordFileEvent[] }> {
    const o = await this.open(caller, objectKey, rawId);
    if (!o.edit) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
    return { items: await this.db.transaction(q => this.rows.events(q, o.scope.companyId, o.table, o.id, EVENTS_LIMIT)) };
  }
}
