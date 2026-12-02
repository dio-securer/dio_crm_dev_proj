#!/usr/bin/env node
// Moving the old leads of one company (dbo.crm_lead) into the engine lead (F9, docs/framework/design/F9-migration.md).
// A dry run by default: it decides every row (new, same, update, conflict, refused, deleted) and writes the report only.
// --apply writes records, their change rows and the link table; in F9 only the synthetic company -1 may be written (owner
// decision: a real company is copied only after the owner has read its dry-run report and approved it). The old tables are
// only read. Nothing is published: the published lead must already have every mapped field. Connection settings come from
// environment variables only; the password is never printed.
//
// Windows PowerShell (after pnpm install --frozen-lockfile; pnpm build, and the CRM_META_DB_* variables as in run-f8-check.mjs):
//   node scripts/meta-db/migrate-legacy-leads.mjs --company 1           (dry run: report only)
//   node scripts/meta-db/migrate-legacy-leads.mjs --company -1 --apply  (synthetic company only)
// Report: .guard/migration/lead-<company>-<time>.json and .md (counts, reasons, examples: old key and hospital name only).
// Exit code: 0 every row moved or the same, 1 some rows refused or in conflict, 2 usage, settings or connection.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendRequire, dist, repo } from './check-common.mjs';
import { errorLine, transactional } from './db.mjs';
import { MSNODESQLV8_HELP, secretsOf, settingsFrom } from './settings.mjs';

export const APPLY_COMPANIES = [-1];
export const USAGE = 'usage: migrate-legacy-leads.mjs --company <id> [--apply]';

/** `{ company, apply }` or `{ error }`. --apply only for the companies F9 may write. */
export function parseMigrateArgs(args) {
  let company, apply = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--apply') apply = true;
    else if (args[i] === '--company' && i + 1 < args.length && company === undefined) { company = args[i + 1]; i += 1; }
    else return { error: `unknown or repeated argument: ${args[i]}` };
  }
  if (company === undefined || !/^-?[1-9][0-9]{0,9}$/.test(company) || !Number.isSafeInteger(Number(company))) return { error: '--company <id> is needed (a whole number, not 0)' };
  const id = Number(company);
  if (apply && !APPLY_COMPANIES.includes(id)) return { error: `--apply is allowed only for company ${APPLY_COMPANIES.join(', ')} in F9; run without --apply for a report` };
  return { company: id, apply };
}

/** The report as Markdown: counts, reasons and examples. Only the old key and the hospital name are shown. */
export function reportMarkdown(r, started) {
  const rows = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${k} | ${n} |`);
  return [
    `# Lead migration ${r.apply ? 'run' : 'dry run'}: company ${r.company}`, '',
    `Started ${started}, run ${r.runId}, ${r.rows} old rows from ${r.sourceTable}.`, '',
    '| Outcome | Rows |', '| --- | --- |', ...rows(r.counts), '',
    '## Refused values (rows)', '', '| Reason and field | Rows |', '| --- | --- |', ...(Object.keys(r.refusals).length ? rows(r.refusals) : ['| none | 0 |']), '',
    '## Notes', '', '| Note | Rows |', '| --- | --- |', ...(Object.keys(r.notes).length ? rows(r.notes) : ['| none | 0 |']), '',
    '## Not moved on purpose', '', ...r.left.map(l => `- ${l.source}: ${l.reason}`), '',
    '## Examples', '', '| Old key | Name | Outcome | Reasons |', '| --- | --- | --- | --- |',
    ...r.examples.map(e => `| ${e.sourceId} | ${(e.name ?? '').replace(/\|/g, '/')} | ${e.outcome} | ${(e.errors ?? []).map(x => `${x.code} ${x.field}`).join(', ')} |`), '',
  ].join('\n');
}

export function writeReport(report, started) {
  const dir = path.join(repo, '.guard/migration');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `lead-${report.company}-${started.replace(/[:.]/g, '-')}`);
  fs.writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(`${base}.md`, reportMarkdown(report, started));
  return path.relative(repo, base);
}

async function main() {
  const parsed = parseMigrateArgs(process.argv.slice(2));
  if (parsed.error) { console.error(`[migrate] ${parsed.error}\n${USAGE}`); process.exitCode = 2; return; }
  const started = new Date().toISOString(), secrets = [];
  let pool;
  try {
    const conn = settingsFrom(process.env);
    secrets.push(...secretsOf(conn.config));
    let sql;
    try { sql = backendRequire(conn.driverModule); } catch (e) { if (conn.driverModule !== 'mssql') console.error(MSNODESQLV8_HELP); throw e; }
    pool = await new sql.ConnectionPool(conn.config).connect();
    const db = transactional(sql, pool, dist('database/sql-params.js').bindParams);
    const { PublishedModels, sqlPublishedPorts } = dist('modules/engine-api/published-model.js');
    const { runMigration } = dist('database/crm-migration.js');
    const published = new PublishedModels(sqlPublishedPorts(db));
    const runId = `lead-${parsed.company}-${started}`;
    const report = await runMigration(db, () => published.current(), { objectKey: 'lead', companyId: parsed.company, apply: parsed.apply, runId });
    const file = writeReport(report, started);
    const { migrationClean } = backendRequire('@dio-crm/engine');
    console.log(`[migrate] ${parsed.apply ? 'run' : 'dry run'} company ${parsed.company}: ${JSON.stringify(report.counts)}  ${file}.md`);
    process.exitCode = migrationClean(report) ? 0 : 1;
  } catch (e) {
    console.error(`[migrate] ${errorLine(e, '', secrets)}`);
    process.exitCode = 2;
  } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
