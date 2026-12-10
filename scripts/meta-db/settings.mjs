// Connection settings of the real-database scripts, from environment variables. No secret has a default.
// The database is PostgreSQL (F13a):
//   CRM_META_DB_SERVER, CRM_META_DB_DATABASE, CRM_META_DB_USER, CRM_META_DB_PASSWORD (all required),
//   CRM_META_DB_PORT (5432), CRM_META_DB_ENCRYPT (true = TLS), CRM_META_DB_TRUST_CERT (false = the certificate is checked)
// F15: a value that is not set is taken from the server's own file backend/.env (CRM_DB_SERVER -> CRM_META_DB_SERVER and
// so on), so the owner's PC keeps the connection in one place. A variable that is set always wins.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const read = env => name => (env[name] ?? '').trim();
export const SERVER_ENV_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backend/.env');

/** The CRM_META_DB_* values a .env text gives: its CRM_DB_* lines (and any CRM_META_DB_* lines), quotes and comments removed. */
export function metaDbFromEnvText(text) {
  const out = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?CRM_(META_)?DB_([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const value = m[3].replace(/^(['"])(.*)\1$/, '$2');
    const key = `CRM_META_DB_${m[2]}`;
    if (m[1] || !(key in out)) out[key] = value;
  }
  return out;
}

/** The environment with the unset CRM_META_DB_* values filled from backend/.env (when the file exists). */
export function withServerEnvFile(env, file = SERVER_ENV_FILE) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return env; }
  const fromFile = metaDbFromEnvText(text), e = read(env), out = { ...env };
  for (const [k, v] of Object.entries(fromFile)) if (!e(k)) out[k] = v;
  return out;
}

export function settingsFrom(given, file = SERVER_ENV_FILE) {
  const env = withServerEnvFile(given, file);
  const e = read(env), auth = e('CRM_META_DB_AUTH') || 'sql';
  if (auth !== 'sql') throw new Error(`CRM_META_DB_AUTH=${auth} belonged to SQL Server; PostgreSQL signs in with a user and a password (unset it)`);
  const missing = ['CRM_META_DB_SERVER', 'CRM_META_DB_DATABASE', 'CRM_META_DB_USER', 'CRM_META_DB_PASSWORD'].filter(n => !e(n));
  if (missing.length) throw new Error(`missing environment variables: ${missing.join(', ')}`);
  const host = e('CRM_META_DB_SERVER'), port = Number(e('CRM_META_DB_PORT') || 5432), database = e('CRM_META_DB_DATABASE');
  const ssl = e('CRM_META_DB_ENCRYPT') === 'true' ? { rejectUnauthorized: e('CRM_META_DB_TRUST_CERT') === 'false' } : false;
  return {
    driverModule: 'pg', summary: { server: host, port, database },
    config: { host, port, database, user: e('CRM_META_DB_USER'), password: e('CRM_META_DB_PASSWORD'), ssl, max: 2, connectionTimeoutMillis: 15000, statement_timeout: 30000 },
  };
}

/** The secret texts of a connection config (the password), so an error line can blank them if a message repeats them. */
export const secretsOf = config => [config?.password].filter(v => typeof v === 'string' && v !== '');

/**
 * The synthetic company of run-engine-api.mjs. It must be negative, so it can never be a real company's id, and
 * the id below it ("another company") must still fit an INT column.
 */
export function checkCompanyId(env) {
  const raw = read(env)('CRM_ENGINE_CHECK_COMPANY_ID');
  const company = raw === '' ? -4242 : /^-?[0-9]{1,10}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(company) || company >= 0 || company - 1 < -2147483648) {
    throw new Error('CRM_ENGINE_CHECK_COMPANY_ID must be a negative integer (from -1 to -2147483647): real company ids are refused');
  }
  return company;
}
