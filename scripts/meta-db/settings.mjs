// Connection settings of the real-database scripts, from environment variables only. No secret has a default.
// The database is PostgreSQL (F13a):
//   CRM_META_DB_SERVER, CRM_META_DB_DATABASE, CRM_META_DB_USER, CRM_META_DB_PASSWORD (all required),
//   CRM_META_DB_PORT (5432), CRM_META_DB_ENCRYPT (true = TLS), CRM_META_DB_TRUST_CERT (false = the certificate is checked)
const read = env => name => (env[name] ?? '').trim();

export function settingsFrom(env) {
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
