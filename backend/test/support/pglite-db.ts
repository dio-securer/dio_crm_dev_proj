// A real PostgreSQL in memory for tests (F13a-1): PGlite runs the PostgreSQL engine inside the test process, so the SQL
// the services send is really parsed and executed. Statements go through the same pg-sql.ts as on the server.
import { PGlite } from '@electric-sql/pglite';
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
    return toResult<T>(await target.query(st.text, st.values));
  };
  return {
    query: run(pg as unknown as Runner),
    transaction: <T>(work: (query: TestDb['query']) => Promise<T>) => pg.transaction(tx => work(run(tx as unknown as Runner))) as Promise<T>,
    script: async sql => { await pg.exec(sql); },
    close: () => pg.close(),
  };
}
