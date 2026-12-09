// The PostgreSQL side of the database layer (F13a-1). The services keep writing SQL with named parameters (`@name`)
// and reading `{ recordset, rowsAffected }`; this file turns the text into what the driver takes (`$1`, `$2`, ...) and
// the driver's answer back into that shape. Pure, so the server (pg) and the tests (PGlite) share it.
import { isTypedParam, paramText } from './sql-params';

export interface DbResult<T = any> { recordset: T[]; rowsAffected: number[] } // eslint-disable-line @typescript-eslint/no-explicit-any
export interface PgStatement { text: string; values: unknown[] }
export interface PgAnswer { rows?: unknown[]; rowCount?: number | null; affectedRows?: number }

const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const DOLLAR_TAG = /\$[A-Za-z_]*\$/y;

/**
 * `@name` becomes `$n` (one number per name, in order of first use). Text in quotes, dollar-quoted text and comments
 * are left as they are. A name the text uses but `params` lacks is an error here, not a puzzling one from the server;
 * a parameter the text does not use is not sent (the server refuses a parameter whose type it cannot infer).
 */
export function toPositional(sql: string, params: Record<string, unknown> = {}): PgStatement {
  const order: string[] = [];
  let out = '', i = 0;
  const copyUntil = (end: string) => { const at = sql.indexOf(end, i); const stop = at < 0 ? sql.length : at + end.length; out += sql.slice(i, stop); i = stop; };
  while (i < sql.length) {
    const c = sql[i], next = sql[i + 1];
    if (c === "'" || c === '"') {
      // A quote doubled inside the text stays inside it.
      let j = i + 1;
      while (j < sql.length) { if (sql[j] === c) { if (sql[j + 1] === c) j += 2; else break; } else j += 1; }
      out += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === '-' && next === '-') { copyUntil('\n'); continue; }
    if (c === '/' && next === '*') { copyUntil('*/'); continue; }
    if (c === '$') {
      DOLLAR_TAG.lastIndex = i;
      const tag = DOLLAR_TAG.exec(sql);
      if (tag) { out += tag[0]; i += tag[0].length; copyUntil(tag[0]); continue; }
    }
    if (c === '@') {
      NAME.lastIndex = i + 1;
      const m = NAME.exec(sql);
      if (m) {
        if (!Object.prototype.hasOwnProperty.call(params, m[0])) throw new Error(`SQL_PARAM_MISSING ${m[0]}`);
        let n = order.indexOf(m[0]);
        if (n < 0) { order.push(m[0]); n = order.length - 1; }
        out += `$${n + 1}`; i += 1 + m[0].length; continue;
      }
    }
    out += c; i += 1;
  }
  return { text: out, values: order.map(name => paramValue(params[name])) };
}

/** A value as the driver takes it: typed dates as ISO text (UTC), undefined as NULL, plain objects and arrays as JSON text. */
export function paramValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (isTypedParam(value)) { const text = paramText(value); return text === null ? null : value.sqlParam === 'date' ? text : `${text}Z`; }
  if (value instanceof Date || Buffer.isBuffer(value) || value === null || typeof value !== 'object') return value;
  return JSON.stringify(value);
}

export function toResult<T>(answer: PgAnswer): DbResult<T> {
  return { recordset: (answer.rows ?? []) as T[], rowsAffected: [answer.rowCount ?? answer.affectedRows ?? 0] };
}

/** PostgreSQL type numbers whose text the layer reads itself, the same way in the server and in the tests. */
export const PG_TYPE = { numeric: 1700, int8: 20, date: 1082, timestamp: 1114 } as const;
export const pgParsers: Record<number, (text: string) => unknown> = {
  // Amounts and ratios are plain numbers in the services (as the older driver gave them).
  [PG_TYPE.numeric]: text => Number(text),
  // Row numbers and counts are bigint; the services use them as plain numbers.
  [PG_TYPE.int8]: text => Number(text),
  // A date is midnight UTC of that day, whatever the server's time zone.
  [PG_TYPE.date]: text => new Date(`${text}T00:00:00.000Z`),
  // A time without zone is UTC (the tables keep timestamptz; this covers expressions).
  [PG_TYPE.timestamp]: text => new Date(`${text.replace(' ', 'T')}Z`),
};
