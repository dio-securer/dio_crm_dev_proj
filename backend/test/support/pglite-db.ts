// A real PostgreSQL in memory for tests (F13a-1): PGlite runs the PostgreSQL engine inside the test process, so the SQL
// the services send is really parsed and executed. Statements go through the same pg-sql.ts as on the server.
import type { PGlite as PGliteEngine } from '@electric-sql/pglite';
// Loaded with Node's own require, not the test runner's: the engine imports its files at run time, which the runner's
// module sandbox only allows with an extra Node flag. This keeps the test command a plain `jest --runInBand`.
const nodeRequire = (process as any).getBuiltinModule('node:module').createRequire(__filename); // eslint-disable-line @typescript-eslint/no-explicit-any
const { PGlite } = nodeRequire('@electric-sql/pglite') as typeof import('@electric-sql/pglite');
type PGlite = PGliteEngine;
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
// The engine lives outside the runner's sandbox, where a test's Date is not its Date: hand dates over as ISO text.
const plain = (values: unknown[] = []) => values.map(v => (Object.prototype.toString.call(v) === '[object Date]' ? (v as Date).toISOString() : v));
const isDate = (v: unknown) => Object.prototype.toString.call(v) === '[object Date]' && !(v instanceof Date);
/** The other way round: a Date the engine made becomes a Date of the test's own kind. */
const local = <A extends { rows?: unknown[] }>(answer: A): A => {
  for (const row of (answer.rows ?? []) as Row[]) for (const k of Object.keys(row)) if (isDate(row[k])) row[k] = new Date(row[k].getTime());
  return answer;
};
import { pgParsers, toPositional, toResult } from '../../src/database/pg-sql';
import type { DbResult } from '../../src/database/pg-sql';

type Runner = { query(text: string, values?: unknown[]): Promise<{ rows?: unknown[]; affectedRows?: number }> };
export interface TestDb {
  query<T = any>(text: string, params?: Record<string, unknown>): Promise<DbResult<T>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  transaction<T>(work: (query: TestDb['query']) => Promise<T>): Promise<T>;
  /** Several statements at once, without parameters (schema scripts). */
  script(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function pgliteDb(): Promise<TestDb> {
  const pg = await PGlite.create({ parsers: pgParsers });
  const run = (target: Runner): TestDb['query'] => async <T>(text: string, params: Record<string, unknown> = {}) => {
    const st = toPositional(text, params);
    return toResult<T>(local(await target.query(st.text, plain(st.values))));
  };
  return {
    query: run(pg as unknown as Runner),
    transaction: <T>(work: (query: TestDb['query']) => Promise<T>) => pg.transaction(tx => work(run(tx as unknown as Runner))) as Promise<T>,
    script: async sql => { await pg.exec(sql); },
    close: () => pg.close(),
  };
}

export interface LoggedStatement { text: string; params: Record<string, unknown> }
let shared: PGlite | undefined;
let turn: Promise<unknown> = Promise.resolve();
// The engine is closed when the test file ends, so the test process can exit.
if (typeof afterAll === 'function') afterAll(async () => { const pg = shared; shared = undefined; turn = Promise.resolve(); await pg?.close(); });
const numbered = (text: string) => { let n = 0; return text.replace(/\?/g, () => `$${++n}`); };

/**
 * The database of the engine tests: one PostgreSQL engine per test file, emptied on every call (starting an engine
 * takes over a second). The record layer's real SQL runs on it unchanged. Only the newest database of a file is usable.
 */
export function testDb() {
  const pg = (shared ??= new PGlite({ parsers: pgParsers }));
  const ready = (turn = turn.then(() => pg.exec('ROLLBACK; DROP SCHEMA public CASCADE; CREATE SCHEMA public;')));
  const log: LoggedStatement[] = [];
  let inTx = false;
  const query = async (text: string, params: Record<string, unknown> = {}): Promise<DbResult<Row>> => {
    log.push({ text, params });
    await ready;
    const st = toPositional(text, params);
    return toResult<Row>(local(await pg.query(st.text, plain(st.values))));
  };
  /** Test set-up and inspection: plain SQL with ? placeholders. */
  const rows = async (text: string, ...values: unknown[]): Promise<Row[]> => { await ready; return local(await pg.query(numbered(text), plain(values))).rows as Row[]; };
  return {
    log,
    query,
    rows,
    one: async (text: string, ...values: unknown[]): Promise<Row> => (await rows(text, ...values))[0],
    exec: async (text: string): Promise<void> => { await ready; await pg.exec(text); },
    columns: (table: string) => rows("SELECT column_name AS name, is_nullable = 'NO' AS notnull FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? ORDER BY ordinal_position", table),
    tables: async () => (await rows("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name")).map(r => String(r.table_name)),
    async transaction<T>(work: (q: typeof query) => Promise<T>): Promise<T> {
      if (inTx) throw new Error('test db: nested transaction');
      inTx = true;
      await ready;
      await pg.exec('BEGIN');
      try { const r = await work(query); await pg.exec('COMMIT'); return r; } catch (e) { await pg.exec('ROLLBACK'); throw e; } finally { inTx = false; }
    },
  };
}
