// Comments on engine records (F15-2). The record decides: whoever can read it reads and adds comments (a comment does
// not change the record, so read-only readers and a record waiting for approval take them too); the writer, or a holder
// of the object's delete grant who may write the record, hides one. Nobody edits a comment. Outside the record's access everything is "not found".
import { canObject, matchesPredicate } from '@dio-crm/engine';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { tableOf } from '../../database/crm-obj-names';
import { RecordComments, type RecordComment } from '../../database/crm-record-comments';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';

export const COMMENT_MAX = 2000;
export const COMMENTS_LIMIT = 200;
const ID = /^[1-9][0-9]{0,14}$/;
export interface CommentView extends RecordComment { canDelete: boolean }
export interface CommentListView { enabled: boolean; canAdd: boolean; max: number; items: CommentView[] }

export class EngineComments {
  constructor(private readonly records: EngineRecords, private readonly db: MetaTransactional, private readonly rows = new RecordComments()) {}

  private async open(caller: Caller, objectKey: string, rawId: string) {
    if (!ID.test(rawId)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const id = Number(rawId);
    const opened = await this.records.open(caller, objectKey);
    const found = await this.records.store.get(opened.shape, opened.scope, opened.predicate, id);
    if (!found || !matchesPredicate(opened.predicate, found.values)) throw new EngineApiError(404, 'RECORD_NOT_FOUND');
    const grants = opened.caller.actor.grants, key = opened.shape.key;
    const enabled = opened.current.model.object(key)?.object.comments?.enabled === true;
    // Hiding another's comment takes the delete grant on a row the caller may write (not one seen read-only, F15-3).
    const del = matchesPredicate(opened.writePredicate, found.values) && (!grants || canObject(grants, key, 'delete'));
    return { ...opened, id, table: tableOf(opened.shape), enabled, del, user: opened.caller.actor.userId };
  }
  private view(o: { user: string; del: boolean; enabled: boolean }, c: RecordComment): CommentView {
    return { ...c, canDelete: o.enabled && (c.createdBy === o.user || o.del) };
  }

  /** Comments stay readable after the object switches them off: they are business records. */
  async list(caller: Caller, objectKey: string, rawId: string): Promise<CommentListView> {
    const o = await this.open(caller, objectKey, rawId);
    const items = await this.db.transaction(q => this.rows.list(q, o.scope.companyId, o.table, o.id, COMMENTS_LIMIT));
    return { enabled: o.enabled, canAdd: o.enabled, max: COMMENT_MAX, items: items.map(c => this.view(o, c)) };
  }

  async add(caller: Caller, objectKey: string, rawId: string, body: unknown): Promise<CommentView> {
    const o = await this.open(caller, objectKey, rawId);
    if (!o.enabled) throw new EngineApiError(409, 'COMMENTS_OFF');
    const text = typeof body === 'object' && body !== null ? (body as { body?: unknown }).body : undefined;
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed || trimmed.length > COMMENT_MAX) throw new EngineApiError(400, 'COMMENT_BODY');
    const made = await this.db.transaction(q => this.rows.insert(q, { companyId: o.scope.companyId, actor: o.user }, o.table, o.id, trimmed, this.records.now()));
    return this.view(o, made);
  }

  async remove(caller: Caller, objectKey: string, rawId: string, commentId: string): Promise<{ id: string; deleted: true }> {
    const o = await this.open(caller, objectKey, rawId);
    const found = await this.db.transaction(q => this.rows.get(q, o.scope.companyId, o.table, o.id, commentId));
    if (!found) throw new EngineApiError(404, 'COMMENT_NOT_FOUND');
    if (!o.enabled) throw new EngineApiError(409, 'COMMENTS_OFF');
    if (!this.view(o, found).canDelete) throw new EngineApiError(403, 'OBJECT_ACCESS_DENIED');
    await this.db.transaction(q => this.rows.hide(q, { companyId: o.scope.companyId, actor: o.user }, found.id, this.records.now()));
    return { id: found.id, deleted: true };
  }
}
