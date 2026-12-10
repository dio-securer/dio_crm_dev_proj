// F13b-1: the connection to the ERP relay DB (SQL Server, "158"). Only from the environment (CRM_ERP_RELAY_DB_*), only for
// the ERP worker process; the CRM server never reads it. TLS is on unless turned off; the session asks for read intent.
// The address, account and password are never written in the repository or printed (`target`, without the address, is what a report shows).
import { z } from 'zod';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const schema = z.object({
  CRM_ERP_RELAY_DB_SERVER: z.string().default(''),
  CRM_ERP_RELAY_DB_PORT: z.coerce.number().int().min(1).max(65535).default(1433),
  CRM_ERP_RELAY_DB_DATABASE: z.string().default(''),
  CRM_ERP_RELAY_DB_USER: z.string().default(''),
  CRM_ERP_RELAY_DB_PASSWORD: z.string().default(''),
  CRM_ERP_RELAY_DB_SCHEMA: z.string().regex(IDENT).default('dbo'),
  CRM_ERP_RELAY_DB_ENCRYPT: z.enum(['true', 'false']).default('true'),
  CRM_ERP_RELAY_DB_TRUST_CERT: z.enum(['true', 'false']).default('false'),
  CRM_ERP_RELAY_DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  CRM_ERP_RELAY_DB_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(60000),
  CRM_ERP_RELAY_DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(0).max(60000).default(5000),
});
const REQUIRED = ['CRM_ERP_RELAY_DB_SERVER', 'CRM_ERP_RELAY_DB_DATABASE', 'CRM_ERP_RELAY_DB_USER', 'CRM_ERP_RELAY_DB_PASSWORD'] as const;

export interface RelaySettings {
  config: {
    server: string; port: number; database: string; user: string; password: string; connectionTimeout: number; requestTimeout: number;
    pool: { max: number; min: number }; options: { encrypt: boolean; trustServerCertificate: boolean; readOnlyIntent: boolean; appName: string };
  };
  schema: string; lockTimeoutMs: number;
  target: { port: number; database: string; encrypt: boolean };
}

export function relaySettingsFrom(env: Record<string, string | undefined>): RelaySettings {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error(`invalid ERP relay settings: ${parsed.error.issues.map(i => i.path.join('.')).join(', ')}`);
  const e = parsed.data;
  const missing = REQUIRED.filter(n => !e[n]);
  if (missing.length) throw new Error(`missing ERP relay settings: ${missing.join(', ')}`);
  const encrypt = e.CRM_ERP_RELAY_DB_ENCRYPT === 'true';
  return {
    config: {
      server: e.CRM_ERP_RELAY_DB_SERVER, port: e.CRM_ERP_RELAY_DB_PORT, database: e.CRM_ERP_RELAY_DB_DATABASE,
      user: e.CRM_ERP_RELAY_DB_USER, password: e.CRM_ERP_RELAY_DB_PASSWORD,
      connectionTimeout: e.CRM_ERP_RELAY_DB_CONNECT_TIMEOUT_MS, requestTimeout: e.CRM_ERP_RELAY_DB_REQUEST_TIMEOUT_MS, pool: { max: 2, min: 0 },
      options: { encrypt, trustServerCertificate: e.CRM_ERP_RELAY_DB_TRUST_CERT === 'true', readOnlyIntent: true, appName: 'dio-crm-erp-worker' },
    },
    schema: e.CRM_ERP_RELAY_DB_SCHEMA, lockTimeoutMs: e.CRM_ERP_RELAY_DB_LOCK_TIMEOUT_MS,
    target: { port: e.CRM_ERP_RELAY_DB_PORT, database: e.CRM_ERP_RELAY_DB_DATABASE, encrypt },
  };
}
