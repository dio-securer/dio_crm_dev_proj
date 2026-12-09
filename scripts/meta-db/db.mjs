// Shared helpers of the real-database scripts: the repository metadata as files, and a transaction helper over pg.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function readMetadata(repo) {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else out.push({ path: rel, content: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  walk('metadata');
  return out;
}

/**
 * The pool the scripts share: the backend's own pg driver with the backend's value parsers (pg-sql.ts), so a number or a
 * date reads here as it does in the API. `close()` ends it, the name the scripts already call.
 */
export async function openPool(backendRequire, pgSql, config) {
  const pg = backendRequire('pg');
  for (const [oid, parse] of Object.entries(pgSql.pgParsers)) pg.types.setTypeParser(Number(oid), parse);
  const pool = new pg.Pool(config);
  pool.on('error', () => undefined); // a dropped idle connection is reported by the next statement, not by a crash
  await pool.query('SELECT 1');
  pool.close = () => pool.end();
  return pool;
}

/**
 * A MetaTransactional over a pg pool: one SQL transaction per call, rolled back on any error; `query` runs one
 * statement on its own, like the backend's database service. `pgSql` is the backend's pg-sql (backend/dist/src/database/
 * pg-sql.js): the same @name binding and the same result shape ({ recordset, rowsAffected }) the API uses.
 */
export function transactional(pool, pgSql) {
  if (typeof pgSql?.toPositional !== 'function') throw new Error('transactional needs the backend pg-sql');
  const run = async (runner, text, params = {}) => {
    const statement = pgSql.toPositional(text, params);
    return pgSql.toResult(await runner.query(statement.text, statement.values));
  };
  return {
    /** One statement outside a transaction (the backend's CrmPeople reads users this way, F10-3). */
    query: (text, params = {}) => run(pool, text, params),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await work((text, params = {}) => run(client, text, params));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        // A failed rollback (e.g. the connection dropped) must not hide the error that caused it.
        try { await client.query('ROLLBACK'); } catch { /* keep the original error */ }
        throw e;
      } finally { client.release(); }
    },
  };
}

/**
 * A failed step as one line: the code, the message, and the driver's own message under it. `secrets` (the password, a connection string) are blanked if a message repeats them.
 */
export function errorLine(e, extra = '', secrets = []) {
  const first = v => (typeof v === 'string' ? v.split('\n')[0].slice(0, 300) : '');
  const parts = [];
  const add = text => { if (text && !parts.includes(text)) parts.push(text); };
  add(e?.code ? `${e.code}${extra}` : '');
  add(first(e?.message));
  for (let cause = e?.originalError ?? e?.cause, depth = 0; cause && depth < 3; cause = cause.originalError ?? cause.cause, depth += 1) add(first(cause.message));
  let line = parts.join(' | ') || String(e);
  for (const secret of secrets) if (typeof secret === 'string' && secret.length >= 4) line = line.split(secret).join('***');
  return line;
}

/** Writes a result file under .guard/real-db/ and prints the verdict and the steps (never a secret: steps hold none). */
export function writeResult(repo, prefix, result) {
  const dir = path.join(repo, '.guard/real-db');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${prefix}-${result.started.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`[meta-db] ${result.verdict}  ${path.relative(repo, file)}`);
  for (const s of result.steps) console.log(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.name}${s.error ? `: ${s.error}` : ''}`);
}

/**
 * The widenings of access declared in guard-raises.json (P6): { file, to } of each, as the owner approves them in the PR.
 * A declaration is removed once its PR has merged (ci-gates.md), but a real database may still hold a version published
 * before that change. So, as dio decided (2026-12-02 22:58Z), the declarations of every committed version of the file in
 * the history of HEAD count too: each was reviewed in its PR. Without git or history only the current file is read.
 */
export function declaredWidenings(repo) {
  const file = path.join(repo, 'guard-raises.json');
  const texts = [...(fs.existsSync(file) ? [fs.readFileSync(file, 'utf8')] : []), ...committedVersions(repo, 'guard-raises.json')];
  const seen = new Set(), out = [];
  for (const text of texts) {
    let raises;
    try { raises = JSON.parse(text).raises; } catch { continue; }
    for (const r of Array.isArray(raises) ? raises : []) {
      if (!(r && r.rule === 'P6' && typeof r.file === 'string' && r.to && typeof r.to === 'object')) continue;
      const entry = { file: r.file, to: { ...r.to } }, key = JSON.stringify(entry);
      if (!seen.has(key)) { seen.add(key); out.push(entry); }
    }
  }
  return out;
}

/** Every committed version of `rel` in the history of HEAD, newest first; [] when git or the history is not there. */
export function committedVersions(repo, rel) {
  const git = args => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  try {
    if (!sameDir(git(['rev-parse', '--show-toplevel']).trim(), repo)) return []; // only the repository's own history
    return git(['log', '--format=%H', 'HEAD', '--', rel]).split('\n').filter(Boolean).map(sha => git(['show', `${sha}:${rel}`]));
  } catch { return []; }
}

function sameDir(a, b) {
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; }
}
