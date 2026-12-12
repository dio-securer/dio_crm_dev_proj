// F13b-5: writing request rows to the ERP relay DB (158) and reading the ERP's answers back. Its own connection without
// the read intent; used only by the send (erp-worker-main --send with all three switches on). One request (a contract with
// its payment plan, an order with its lines) is one transaction: all its rows or none. A request whose key is already on
// 158 is not written again, so a send that stopped half way can simply run again. No row content is logged here.
import sql from 'mssql';
import type { AnswerRow, RelayValue, SendRow } from '@dio-crm/engine';
import type { RelaySettings } from './relay-settings';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const DATES = new Set(['date', 'datetime', 'datetime2', 'smalldatetime']);
const NUMBERS = new Set(['decimal', 'numeric', 'money', 'smallmoney', 'float', 'real']);
const INTEGERS = new Set(['int', 'bigint', 'smallint', 'tinyint', 'bit']);
const COLUMNS = `SELECT c.name AS column_name, t.name AS type_name, CONVERT(int, c.precision) AS num_precision, CONVERT(int, c.scale) AS num_scale,
  CONVERT(int, c.is_identity) AS is_identity FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
  WHERE c.object_id = OBJECT_ID(@full) ORDER BY c.column_id`;

export interface WriteColumn { column: string; type: string; precision: number; scale: number; identity: boolean }
export type WriteResult = 'WRITTEN' | 'ALREADY_THERE';
/** A column the map names but the relay table lacks: the send stops before writing anything. */
export class RelayColumnMissing extends Error {
  readonly code = 'RELAY_COLUMN_MISSING';
  constructor(table: string, column: string) { super(`RELAY_COLUMN_MISSING ${table}.${column}`); }
}
const named = (name: string) => { if (!IDENT.test(name)) throw new Error('bad relay name'); return `[${name}]`; };

/** The SQL of one value, by the column's real type: dates from ISO text (style 126), numbers from text, the relay clock as GETDATE(). */
export function valueSql(c: WriteColumn, slot: string, value: RelayValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'object') return 'GETDATE()';
  const type = c.type.toLowerCase();
  if (DATES.has(type)) return `CONVERT(${type}, ${slot}, 126)`;
  if (INTEGERS.has(type)) return `CONVERT(${type}, ${slot})`;
  if (NUMBERS.has(type)) return type === 'decimal' || type === 'numeric' ? `CONVERT(decimal(${Math.trunc(c.precision)}, ${Math.trunc(c.scale)}), ${slot})` : `CONVERT(${type}, ${slot})`;
  return slot;
}
const paramText = (v: RelayValue) => (v === null || typeof v === 'object' ? null : String(v));

/** The INSERT of one row; `nextNumber`: a NOT NULL number column the ERP does not number itself (max + 1 under lock). */
export function insertSql(schema: string, row: SendRow, columns: Map<string, WriteColumn>, nextNumber: string | undefined, prefix: string):
  { text: string; params: Record<string, string | null> } {
  const names: string[] = [], exprs: string[] = [], params: Record<string, string | null> = {};
  let n = 0;
  for (const [key, value] of Object.entries(row.values)) {
    const c = columns.get(key.toLowerCase());
    if (!c) throw new RelayColumnMissing(row.table, key);
    if (c.identity) continue;
    const slot = `@${prefix}${n++}`;
    names.push(named(c.column)); exprs.push(valueSql(c, slot, value)); params[slot.slice(1)] = paramText(value);
  }
  const table = `${named(schema)}.${named(row.table)}`;
  const next = nextNumber ? columns.get(nextNumber.toLowerCase()) : undefined;
  if (next && !next.identity && !(nextNumber! in row.values)) {
    names.push(named(next.column));
    exprs.push(`(SELECT ISNULL(MAX(${named(next.column)}), 0) + 1 FROM ${table} WITH (UPDLOCK, HOLDLOCK))`);
  }
  return { text: `INSERT INTO ${table} (${names.join(', ')}) SELECT ${exprs.join(', ')}`, params };
}

export class RelayWriter {
  private readonly cache = new Map<string, Map<string, WriteColumn>>();
  private constructor(private readonly pool: sql.ConnectionPool, private readonly settings: RelaySettings) {}

  static async open(settings: RelaySettings): Promise<RelayWriter> {
    const config = { ...settings.config, options: { ...settings.config.options, readOnlyIntent: false } };
    const pool = new sql.ConnectionPool(config as sql.config);
    await pool.connect();
    return new RelayWriter(pool, settings);
  }

  private lockSql(): string {
    const lockMs = Math.trunc(this.settings.lockTimeoutMs);
    if (!Number.isSafeInteger(lockMs) || lockMs < 0 || lockMs > 60000) throw new Error('lock timeout out of range');
    return `SET LOCK_TIMEOUT ${lockMs}; `;
  }

  /** The real columns of one relay table (by lower-case name). */
  async columns(table: string): Promise<Map<string, WriteColumn>> {
    const hit = this.cache.get(table);
    if (hit) return hit;
    const r = this.pool.request();
    r.input('full', sql.NVarChar(300), `${named(this.settings.schema)}.${named(table)}`);
    const rows = (await r.query(COLUMNS)).recordset as Record<string, unknown>[];
    if (!rows.length) throw new Error(`RELAY_TABLE_MISSING ${table}`);
    const map = new Map(rows.map(c => [String(c.column_name).toLowerCase(), {
      column: String(c.column_name), type: String(c.type_name), precision: Number(c.num_precision), scale: Number(c.num_scale), identity: Number(c.is_identity) === 1,
    }]));
    this.cache.set(table, map);
    return map;
  }

  /** Writes one request (its rows, the first row's key names it) in one transaction, unless that key is already there. */
  async writeRequest(rows: SendRow[], nextNumber: Record<string, string> = {}): Promise<WriteResult> {
    if (!rows.length) throw new Error('empty request');
    const first = rows[0], key = first.values.U_Key;
    if (typeof key !== 'string' || !key) throw new Error('request without U_Key');
    const tables = new Map<string, Map<string, WriteColumn>>();
    for (const r of rows) if (!tables.has(r.table)) tables.set(r.table, await this.columns(r.table));
    const tx = new sql.Transaction(this.pool);
    await tx.begin();
    try {
      const probe = new sql.Request(tx);
      probe.input('key', sql.NVarChar(100), key);
      const there = await probe.query(`${this.lockSql()}SELECT TOP 1 1 AS hit FROM ${named(this.settings.schema)}.${named(first.table)} WITH (UPDLOCK, HOLDLOCK) WHERE [U_Key] = @key`);
      if (there.recordset.length) { await tx.rollback(); return 'ALREADY_THERE'; }
      for (const [i, row] of rows.entries()) {
        const s = insertSql(this.settings.schema, row, tables.get(row.table)!, nextNumber[row.table], `r${i}_`);
        const req = new sql.Request(tx);
        for (const [k, v] of Object.entries(s.params)) req.input(k, sql.NVarChar(sql.MAX), v);
        await req.query(`${this.lockSql()}${s.text}`);
      }
      await tx.commit();
      return 'WRITTEN';
    } catch (e) {
      try { await tx.rollback(); } catch { /* the transaction may have ended with the error */ }
      throw e;
    }
  }

  /** The rows of `table` whose U_Key is one of `keys` (at most 500), the wanted columns as text (a column the table lacks reads as null). */
  async answers(table: string, keys: readonly string[], wanted: readonly string[]): Promise<AnswerRow[]> {
    if (!keys.length) return [];
    if (keys.length > 500) throw new Error('too many keys');
    const cols = await this.columns(table);
    const present = wanted.filter(w => cols.has(w.toLowerCase()));
    const r = this.pool.request();
    keys.forEach((k, i) => r.input(`k${i}`, sql.NVarChar(100), k));
    const select = present.map(w => {
      const c = cols.get(w.toLowerCase())!;
      return `CONVERT(nvarchar(max), ${named(c.column)}${DATES.has(c.type.toLowerCase()) ? ', 126' : ''}) AS ${named(w)}`;
    });
    const res = await r.query(`${this.lockSql()}SET DEADLOCK_PRIORITY LOW; SELECT ${select.join(', ')} FROM ${named(this.settings.schema)}.${named(table)}
      WHERE [U_Key] IN (${keys.map((_, i) => `@k${i}`).join(', ')})`);
    return (res.recordset as AnswerRow[]).map(row => Object.fromEntries(wanted.map(w => [w, (row[w] ?? null) as string | null])));
  }

  async close(): Promise<void> { await this.pool.close(); }
}
