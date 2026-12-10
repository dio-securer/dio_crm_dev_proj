// F13b-1: the ERP relay DB (SQL Server) connection. T-SQL lives only in *.tsql.ts files here (the PostgreSQL statement
// check skips them; scripts/erp-relay checks them on a real SQL Server). Until the switch-over day the worker only reads:
// every batch starts with SET LOCK_TIMEOUT and DEADLOCK_PRIORITY LOW, so it gives way to the ERP batch and never waits long.
// No row content is logged here.
import sql from 'mssql';
import type { RelayColumn } from '@dio-crm/engine';
import type { RelaySettings } from './relay-settings';

export interface RelayPermissions { select: boolean; insert: boolean; update: boolean; delete: boolean; execute: boolean; owner: boolean }
export interface RelayServer { version: string; edition: string; collation: string; compatibility: number }

const PERMS = `SELECT HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'SELECT') AS can_select,
  HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'INSERT') AS can_insert, HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'UPDATE') AS can_update,
  HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'DELETE') AS can_delete, HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'EXECUTE') AS can_execute,
  IS_ROLEMEMBER('db_owner') AS is_owner`;
const SERVER = `SELECT CONVERT(nvarchar(128), SERVERPROPERTY('ProductVersion')) AS version,
  CONVERT(nvarchar(128), SERVERPROPERTY('Edition')) AS edition, CONVERT(nvarchar(128), DATABASEPROPERTYEX(DB_NAME(), 'Collation')) AS db_collation,
  (SELECT compatibility_level FROM sys.databases WHERE name = DB_NAME()) AS compatibility`;
const COLUMNS = `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
  CHARACTER_MAXIMUM_LENGTH AS char_length, CONVERT(int, NUMERIC_PRECISION) AS num_precision, NUMERIC_SCALE AS num_scale,
  CASE WHEN IS_NULLABLE = 'YES' THEN 1 ELSE 0 END AS is_nullable
  FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @schema ORDER BY TABLE_NAME, ORDINAL_POSITION`;

const KEYS = `SELECT t.name AS table_name, i.name AS index_name, CONVERT(int, i.is_primary_key) AS is_primary, c.name AS column_name, ic.key_ordinal AS ordinal
  FROM sys.indexes i JOIN sys.tables t ON t.object_id = i.object_id JOIN sys.schemas s ON s.schema_id = t.schema_id
  JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal > 0
  JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE s.name = @schema AND i.is_unique = 1 ORDER BY t.name, i.is_primary_key DESC, i.name, ic.key_ordinal`;
/** A unique key of a relay table (the primary key first). */
export interface RelayKey { table: string; name: string; primary: boolean; columns: string[] }

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const DATES = new Set(['date', 'datetime', 'datetime2', 'smalldatetime', 'datetimeoffset', 'time']);
/** A column as text: dates and times in ISO form (style 126), everything else as SQL Server writes it (decimals exact). */
export function textOf(c: Pick<RelayColumn, 'column' | 'type'>): string {
  if (!IDENT.test(c.column)) throw new Error('bad relay column name');
  const style = DATES.has(c.type.toLowerCase()) ? ', 126' : '';
  return `CONVERT(nvarchar(max), [${c.column}]${style}) AS [${c.column}]`;
}
/** The stamp as 23 characters (style 126 leaves out .000 when the milliseconds are zero). */
const STAMP_OF = (col: string) => `LEFT(CONVERT(varchar(23), [${col}], 126) + '.000', 23)`;
export type RelayRow = Record<string, string | null>;

const bool = (v: unknown) => v === 1 || v === true;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export class RelayDb {
  private constructor(private readonly pool: sql.ConnectionPool, private readonly settings: RelaySettings) {}

  static async open(settings: RelaySettings): Promise<RelayDb> {
    const pool = new sql.ConnectionPool(settings.config as sql.config);
    await pool.connect();
    return new RelayDb(pool, settings);
  }

  /** One read batch: lock wait limited, low deadlock priority, then the statement. */
  private async read(statement: string, params: Record<string, string> = {}): Promise<Record<string, unknown>[]> {
    const r = this.pool.request();
    for (const [k, v] of Object.entries(params)) r.input(k, sql.NVarChar(128), v);
    // SET LOCK_TIMEOUT takes no variable: the value is an integer the settings checked (0 to 60000).
    const lockMs = Math.trunc(this.settings.lockTimeoutMs);
    if (!Number.isSafeInteger(lockMs) || lockMs < 0 || lockMs > 60000) throw new Error('lock timeout out of range');
    const result = await r.query(`SET LOCK_TIMEOUT ${lockMs}; SET DEADLOCK_PRIORITY LOW; ${statement}`);
    return result.recordset as Record<string, unknown>[];
  }

  async permissions(): Promise<RelayPermissions> {
    const [p] = await this.read(PERMS);
    return { select: bool(p.can_select), insert: bool(p.can_insert), update: bool(p.can_update), delete: bool(p.can_delete),
      execute: bool(p.can_execute), owner: bool(p.is_owner) };
  }

  async server(): Promise<RelayServer> {
    const [s] = await this.read(SERVER);
    return { version: String(s.version), edition: String(s.edition), collation: String(s.db_collation), compatibility: Number(s.compatibility) };
  }

  async columns(): Promise<RelayColumn[]> {
    return (await this.read(COLUMNS, { schema: this.settings.schema })).map(c => ({
      table: String(c.table_name), column: String(c.column_name), type: String(c.data_type),
      length: num(c.char_length), precision: num(c.num_precision), scale: num(c.num_scale), nullable: bool(c.is_nullable),
    }));
  }

  async keys(): Promise<RelayKey[]> {
    const keys = new Map<string, RelayKey>();
    for (const r of await this.read(KEYS, { schema: this.settings.schema })) {
      const id = `${r.table_name}\u0000${r.index_name}`;
      const k = keys.get(id) ?? { table: String(r.table_name), name: String(r.index_name), primary: bool(r.is_primary), columns: [] };
      k.columns.push(String(r.column_name));
      keys.set(id, k);
    }
    return [...keys.values()];
  }

  /** The relay server's clock, as a 23-character stamp. */
  async now(): Promise<string> {
    const [r] = await this.read(`SELECT ${STAMP_OF('t')} AS now FROM (SELECT GETDATE() AS t) x`);
    return String(r.now);
  }

  /**
   * Streams the rows of one table whose stamp is after `after` (all rows when null), `batch` rows at a time, unsorted.
   * `stamp` in each row is the 23-character stamp; the columns are those given (from columns()).
   */
  async readSince(table: string, columns: RelayColumn[], stampCol: string, after: string | null, batch: number,
    onRows: (rows: RelayRow[]) => Promise<void>): Promise<number> {
    if (!IDENT.test(table) || !IDENT.test(stampCol) || !IDENT.test(this.settings.schema)) throw new Error('bad relay table name');
    const lockMs = Math.trunc(this.settings.lockTimeoutMs);
    const where = after === null ? '' : `WHERE [${stampCol}] > CONVERT(datetime, @after, 126)`;
    const text = `SET LOCK_TIMEOUT ${lockMs}; SET DEADLOCK_PRIORITY LOW; SELECT ${columns.map(textOf).join(', ')}, ${STAMP_OF(stampCol)} AS [__stamp]
      FROM [${this.settings.schema}].[${table}] ${where}`;
    const request = this.pool.request();
    if (after !== null) request.input('after', sql.VarChar(23), after);
    request.stream = true;
    let pending: RelayRow[] = [], total = 0, failed: unknown;
    const flush = async () => { const rows = pending; pending = []; if (rows.length) await onRows(rows); };
    await new Promise<void>((resolve, reject) => {
      request.on('row', (row: RelayRow) => {
        pending.push(row); total += 1;
        if (pending.length >= batch) { request.pause(); flush().then(() => request.resume(), e => { failed = e; request.cancel(); }); }
      });
      request.on('error', e => { failed = failed ?? e; });
      request.on('done', () => (failed ? reject(failed) : resolve()));
      void request.query(text);
    });
    await flush();
    return total;
  }

  async close(): Promise<void> { await this.pool.close(); }
}
