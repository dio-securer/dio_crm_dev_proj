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

  async close(): Promise<void> { await this.pool.close(); }
}
