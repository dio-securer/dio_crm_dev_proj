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
/** Folders whose statements are written for PostgreSQL already. `quoted` folders keep statements in '...' and "..." too. */
const CONVERTED: { dir: string; quoted: boolean }[] = [{ dir: 'modules', quoted: false }, { dir: 'customization', quoted: true }, { dir: 'integration', quoted: true },
  { dir: 'globalization', quoted: false }, { dir: 'ops', quoted: false }, { dir: 'security', quoted: false }];
const SKIP = /\.spec\.ts$|^mock\.|\.tsql\.ts$/; // *.tsql.ts: T-SQL for the ERP relay DB (SQL Server), checked by scripts/erp-relay
const STATEMENT = /^\s*(SELECT|INSERT|UPDATE|DELETE|MERGE|WITH)\b/;
/**
 * Tables the configuration layer reads and writes that no script in database/ creates (true before F13a as well).
 * Statements on them cannot be parsed until their definitions exist; the test fails when a table outside this list is missing.
 */
const NO_DEFINITION = /^crm_(config|extension|hq|standard)_/;

describe('service SQL on PostgreSQL', () => {
  it('prepares every fixed statement of the converted folders', async () => {
    const db = testDb();
    for (const s of scripts('migrations')) await db.exec(s);
    const failures: string[] = [];
    let checked = 0, dynamic = 0, undefinedTable = 0;
    for (const { dir, quoted } of CONVERTED) for (const file of sourceFiles(join(src, dir), SKIP)) for (const lit of sqlLiterals(file, quoted)) {
      if (lit.dynamic || (quoted && !STATEMENT.test(lit.text))) { dynamic += 1; continue; }
      const names = [...new Set([...lit.text.matchAll(/@(\w+)/g)].map(m => m[1]))];
      const where = `${relative(src, file)}:${lit.line}`;
      try {
        const st = toPositional(lit.text.trim().replace(/;$/, ''), Object.fromEntries(names.map(n => [n, null])));
        await db.exec(`PREPARE s AS ${st.text}; DEALLOCATE s;`);
        checked += 1;
      } catch (e) {
        await db.exec('DEALLOCATE ALL');
        const missing = /relation "(\w+)" does not exist/.exec((e as Error).message);
        if (missing && NO_DEFINITION.test(missing[1])) undefinedTable += 1;
        else failures.push(`${where} ${(e as Error).message}`);
      }
    }
    console.info(`service SQL: ${checked} statements prepared, ${dynamic} built at run time (not checked), ${undefinedTable} on tables without a definition (not checked)`); // eslint-disable-line no-console
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(350);
  }, 300000);
});
