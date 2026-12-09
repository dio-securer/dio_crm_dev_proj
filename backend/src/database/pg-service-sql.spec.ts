// F13a-4: every fixed SQL statement in the service sources is parsed by a PostgreSQL engine (PGlite) against the real
// schema scripts. PREPARE checks the wording, the tables and columns, and the types of the comparisons; nothing runs.
// Statements built at run time (with ${...} left in them) cannot be checked this way and are counted.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { testDb } from '../../test/support/pglite-db';
import { sourceFiles, sqlLiterals } from '../../test/support/sql-literals';
import { toPositional } from './pg-sql';

const src = resolve(__dirname, '..');
const root = resolve(__dirname, '../../../database/postgres');
const scripts = (dir: string) => readdirSync(join(root, dir)).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(join(root, dir, f), 'utf8'));
/** Folders whose statements are written for PostgreSQL already; the list grows as F13a goes on. */
const CONVERTED = ['modules'];
const SKIP = /\.spec\.ts$|^mock\./;

describe('service SQL on PostgreSQL', () => {
  it('prepares every fixed statement of the converted folders', async () => {
    const db = testDb();
    for (const s of scripts('migrations')) await db.exec(s);
    const failures: string[] = [];
    let checked = 0, dynamic = 0;
    for (const dir of CONVERTED) for (const file of sourceFiles(join(src, dir), SKIP)) for (const lit of sqlLiterals(file)) {
      if (lit.dynamic) { dynamic += 1; continue; }
      const names = [...new Set([...lit.text.matchAll(/@(\w+)/g)].map(m => m[1]))];
      const where = `${relative(src, file)}:${lit.line}`;
      try {
        const st = toPositional(lit.text.trim().replace(/;$/, ''), Object.fromEntries(names.map(n => [n, null])));
        await db.exec(`PREPARE s AS ${st.text}; DEALLOCATE s;`);
        checked += 1;
      } catch (e) {
        await db.exec('DEALLOCATE ALL');
        failures.push(`${where} ${(e as Error).message}`);
      }
    }
    console.info(`service SQL: ${checked} statements prepared, ${dynamic} built at run time (not checked)`); // eslint-disable-line no-console
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(100);
  }, 120000);
});
