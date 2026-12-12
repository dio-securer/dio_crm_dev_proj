#!/usr/bin/env node
// Moves the account field dental_clinic_type from the CRM's own code list (V01..V05) to the ERP common code BC505
// (owner decision 2026-12-12 "진행"; value pairs confirmed in /mnt/project-files/f13b, sal_kd row): V01 -> BC505800,
// V02 -> BC505600, V03 -> BC505700, V04 -> BC505850, V05 -> empty (BC505 has no such code). Any other value is left as it
// is and counted. A dry run by default: it counts the values only. --apply changes them in one transaction.
// Only counts are printed, never a record. Connection settings as the other meta-db scripts (settings.mjs).
//
// Windows PowerShell (after pnpm build):
//   node scripts/meta-db/move-dental-clinic-type.mjs           (dry run: counts per value)
//   node scripts/meta-db/move-dental-clinic-type.mjs --apply   (changes the values)
// Exit code: 0 done, 1 values left that have no pair, 2 usage, settings or connection.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendRequire, repo } from './check-common.mjs';
import { errorLine, openPool, transactional } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const PG_SQL = () => backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js'));

export const OBJECT = 'account', FIELD = 'dental_clinic_type';
export const PAIRS = Object.freeze({ V01: 'BC505800', V02: 'BC505600', V03: 'BC505700', V04: 'BC505850', V05: null });
export const USAGE = 'usage: move-dental-clinic-type.mjs [--apply]';
const TABLE = /^crm_obj_[a-z][a-z0-9_]{0,99}$/, COLUMN = /^f_[a-z][a-z0-9_]{0,99}$/;

export function parseArgs(args) {
  if (args.length === 0) return { apply: false };
  if (args.length === 1 && args[0] === '--apply') return { apply: true };
  return { error: `unknown argument: ${args.find(a => a !== '--apply') ?? args[1]}` };
}

/** The live physical table and column from crm_meta_obj_name rows, else the default names; refuses a name that is not safe. */
export function physicalNames(rows) {
  const live = (scope, key) => rows.find(r => r.scope === scope && r.name_key === key && (r.retired === null || r.retired === undefined))?.physical;
  const table = live('', OBJECT) ?? `crm_obj_${OBJECT}`;
  const column = live(table, FIELD) ?? `f_${FIELD}`;
  if (!TABLE.test(table) || !COLUMN.test(column)) throw new Error('BAD_PHYSICAL_NAME');
  return { table, column };
}

/** What the counts mean: rows to change per old value, rows already on BC505, rows with a value that has no pair. */
export function plan(counts) {
  const out = { change: {}, already: 0, empty: 0, unknown: {} };
  for (const { value, n } of counts) {
    const count = Number(n);
    if (value === null || value === '') out.empty += count;
    else if (Object.hasOwn(PAIRS, value)) out.change[value] = count;
    else if (/^BC505[0-9]{3}$/.test(value)) out.already += count;
    else out.unknown[value] = count;
  }
  return out;
}

export function updateSql(table, column) {
  const cases = Object.entries(PAIRS).map(([from, to]) => `WHEN '${from}' THEN ${to === null ? 'NULL' : `'${to}'`}`).join(' ');
  return `UPDATE "${table}" SET "${column}" = CASE "${column}" ${cases} END, "updated_at" = now() WHERE "${column}" IN (${Object.keys(PAIRS).map(k => `'${k}'`).join(', ')})`;
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) { console.error(`[bc505] ${parsed.error}\n${USAGE}`); process.exitCode = 2; return; }
  const secrets = [];
  let pool;
  try {
    const conn = settingsFrom(process.env);
    secrets.push(...secretsOf(conn.config));
    pool = await openPool(backendRequire, PG_SQL(), conn.config);
    const db = transactional(pool, PG_SQL());
    const result = await db.transaction(async q => {
      const names = (await q('SELECT "scope", "name_key", "physical", "retired" FROM "crm_meta_obj_name"')).recordset;
      const { table, column } = physicalNames(names);
      const counts = (await q(`SELECT "${column}" AS value, count(*) AS n FROM "${table}" GROUP BY "${column}"`)).recordset;
      const before = plan(counts);
      const changed = parsed.apply ? (await q(updateSql(table, column))).rowsAffected[0] ?? 0 : 0;
      return { before, changed };
    });
    const { before, changed } = result;
    console.log(`[bc505] ${parsed.apply ? 'applied' : 'dry run'}: to change ${JSON.stringify(before.change)}, already BC505 ${before.already}, empty ${before.empty}, no pair ${JSON.stringify(before.unknown)}${parsed.apply ? `, changed ${changed}` : ''}`);
    process.exitCode = Object.keys(before.unknown).length ? 1 : 0;
  } catch (e) {
    console.error(`[bc505] ${errorLine(e, '', secrets)}`);
    process.exitCode = 2;
  } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
