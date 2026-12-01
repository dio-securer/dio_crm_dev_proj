// In-app notifications of the engine (F5-2, docs/framework/design/F5-approval.md). Not the old crm_notification table: that one
// stores finished one-language text under a numeric user id and has no record reference to filter by row access. Here a
// notification keeps the event, the record and the text parameters; the text is made when it is read, in the reader's
// locale, and only when the reader can read the record then (F5-4). The table is made on first use, in the event's transaction.
import { userKey } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import type { RecordScope } from './crm-obj-sql';
import { dateTimeParam } from './sql-params';

const TABLE = 'crm_engine_notification';
export const CRM_ENGINE_NOTIFICATION_SCHEMA = [
  `IF OBJECT_ID(N'dbo.${TABLE}', N'U') IS NULL
CREATE TABLE dbo.[${TABLE}] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_${TABLE}] PRIMARY KEY, [company_id] BIGINT NOT NULL, [recipient] NVARCHAR(100) NOT NULL, [event_key] NVARCHAR(50) NOT NULL, [object_key] NVARCHAR(100) NOT NULL, [record_table] NVARCHAR(128) NOT NULL, [record_id] BIGINT NOT NULL, [request_id] BIGINT NULL, [actor] NVARCHAR(100) NOT NULL, [params_json] NVARCHAR(MAX) NOT NULL, [created_at] DATETIME2(3) NOT NULL, [read_at] DATETIME2(3) NULL)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_${TABLE}_recipient' AND object_id = OBJECT_ID(N'dbo.${TABLE}'))
CREATE INDEX [ix_${TABLE}_recipient] ON dbo.[${TABLE}] ([company_id], [recipient], [read_at], [id])`,
];

export interface NewEngineNotification {
  recipient: string; eventKey: string; objectKey: string; recordTable: string; recordId: number; requestId?: number;
  /** Text parameters that are not record values (e.g. the action key, the target state code). */
  params: Record<string, string>;
}
export interface StoredEngineNotification extends Omit<NewEngineNotification, 'requestId'> {
  id: string; requestId: number | null; actor: string; createdAt: string; readAt: string | null;
}
export interface NotificationListQuery { recipient: string; unread?: boolean; limit: number; offset: number }

/** Notification work inside a record transaction (RecordTx.notifications); `scope.actor` is who caused the event. */
export interface NotificationTx {
  write(scope: RecordScope, list: readonly NewEngineNotification[]): Promise<void>;
  /** The recipient's notifications, newest first. Row access is applied by the caller, per record (F5-4). */
  list(scope: RecordScope, q: NotificationListQuery): Promise<StoredEngineNotification[]>;
  /** Marks one of the recipient's notifications read. False when there is no such notification of theirs (a 404). */
  markRead(scope: RecordScope, recipient: string, id: number): Promise<boolean>;
  markAllRead(scope: RecordScope, recipient: string): Promise<void>;
}

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v : new Date(String(v))).toISOString();
const COLUMNS = '[id], [recipient], [event_key], [object_key], [record_table], [record_id], [request_id], [actor], [params_json], [created_at], [read_at]';
const notificationOf = (r: Row): StoredEngineNotification => ({
  id: String(r.id), recipient: String(r.recipient), eventKey: String(r.event_key), objectKey: String(r.object_key), recordTable: String(r.record_table),
  recordId: Number(r.record_id), requestId: r.request_id === null || r.request_id === undefined ? null : Number(r.request_id), actor: String(r.actor),
  params: JSON.parse(String(r.params_json)), createdAt: iso(r.created_at), readAt: r.read_at === null || r.read_at === undefined ? null : iso(r.read_at),
});

export function notificationTx(query: MetaQuery, now: Date): NotificationTx {
  let ready = false;
  const ensure = async () => { if (ready) return; for (const s of CRM_ENGINE_NOTIFICATION_SCHEMA) await query(s); ready = true; };
  return {
    async write(scope, list) {
      if (!list.length) return;
      await ensure();
      for (const n of list) {
        await query(`INSERT INTO dbo.[${TABLE}] ([company_id], [recipient], [event_key], [object_key], [record_table], [record_id], [request_id], [actor], [params_json], [created_at], [read_at]) VALUES (@company, @recipient, @event, @object, @table, @record, @request, @actor, @params, @at, NULL)`,
          { company: scope.companyId, recipient: userKey(n.recipient), event: n.eventKey, object: n.objectKey, table: n.recordTable, record: n.recordId,
            request: n.requestId ?? null, actor: userKey(scope.actor), params: JSON.stringify(n.params), at: dateTimeParam(now) });
      }
    },
    async list(scope, q) {
      await ensure();
      const unread = q.unread ? ' AND [read_at] IS NULL' : '';
      const rows = (await query(`SELECT ${COLUMNS} FROM dbo.[${TABLE}] WHERE [company_id] = @company AND [recipient] = @recipient${unread} ORDER BY [id] DESC OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`,
        { company: scope.companyId, recipient: userKey(q.recipient), limit: q.limit, offset: q.offset })).recordset;
      return rows.map(notificationOf);
    },
    async markRead(scope, recipient, id) {
      await ensure();
      const params = { company: scope.companyId, recipient: userKey(recipient), id };
      const [row] = (await query(`SELECT [id], [read_at] FROM dbo.[${TABLE}] WITH (UPDLOCK, ROWLOCK) WHERE [company_id] = @company AND [recipient] = @recipient AND [id] = @id`, params)).recordset;
      if (!row) return false;
      if (row.read_at === null || row.read_at === undefined) {
        await query(`UPDATE dbo.[${TABLE}] SET [read_at] = @at WHERE [company_id] = @company AND [recipient] = @recipient AND [id] = @id`, { ...params, at: dateTimeParam(now) });
      }
      return true;
    },
    async markAllRead(scope, recipient) {
      await ensure();
      await query(`UPDATE dbo.[${TABLE}] SET [read_at] = @at WHERE [company_id] = @company AND [recipient] = @recipient AND [read_at] IS NULL`,
        { company: scope.companyId, recipient: userKey(recipient), at: dateTimeParam(now) });
    },
  };
}
