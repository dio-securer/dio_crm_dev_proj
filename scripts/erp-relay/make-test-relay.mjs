#!/usr/bin/env node
// F13b-1: makes a synthetic ERP relay DB on a local SQL Server (never on 158): the documented relay tables, empty, and a
// read-only login, so the worker's T-SQL runs for real. Run as an administrator of that local server:
//   CRM_ERP_RELAY_ADMIN_PASSWORD=... node scripts/erp-relay/make-test-relay.mjs [--port 14333] [--database dio_relay_test]
// The read-only login is erp_reader with the password in CRM_ERP_RELAY_TEST_READER_PASSWORD. Built backend needed (pnpm build).
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const backend = createRequire(path.join(repo, 'backend/package.json'));
const sql = backend('mssql');
const { expectedRelayTables } = backend(path.join(repo, 'backend/dist/src/integration/erp-relay/relay-tables.js'));

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const TYPE = /^[a-z]+(\((\d+|max)(,\d+)?\))?$/;
const host = arg('--host', '127.0.0.1'), port = Number(arg('--port', '14333')), database = arg('--database', 'dio_relay_test');
const admin = process.env.CRM_ERP_RELAY_ADMIN_PASSWORD, reader = process.env.CRM_ERP_RELAY_TEST_READER_PASSWORD;
if (!admin || !reader) { console.error('set CRM_ERP_RELAY_ADMIN_PASSWORD and CRM_ERP_RELAY_TEST_READER_PASSWORD'); process.exit(2); }
if (!IDENT.test(database) || ['127.0.0.1', 'localhost'].indexOf(host) < 0) { console.error('a plain database name on a local server only'); process.exit(2); }

const ddl = Object.entries(expectedRelayTables()).map(([table, t]) => {
  if (!IDENT.test(table)) throw new Error(`bad table ${table}`);
  const cols = t.columns.map(c => {
    if (!IDENT.test(c.name) || !TYPE.test(c.type)) throw new Error(`bad column ${table}.${c.name}`);
    return `[${c.name}] ${c.type} ${c.nullable ? 'NULL' : 'NOT NULL'}`;
  });
  return `CREATE TABLE dbo.[${table}] (${cols.join(', ')});`;
});

const pool = await new sql.ConnectionPool({ server: host, port, user: 'sa', password: admin, database: 'master', options: { encrypt: true, trustServerCertificate: true } }).connect();
try {
  await pool.request().batch(`IF DB_ID('${database}') IS NOT NULL BEGIN ALTER DATABASE [${database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${database}]; END;
    CREATE DATABASE [${database}] COLLATE Korean_Wansung_CI_AS;`);
  await pool.request().input('pw', sql.NVarChar, reader).batch(`IF SUSER_ID('erp_reader') IS NULL BEGIN
    DECLARE @s nvarchar(max) = N'CREATE LOGIN erp_reader WITH PASSWORD = ' + QUOTENAME(@pw, ''''); EXEC (@s); END
    ELSE BEGIN DECLARE @a nvarchar(max) = N'ALTER LOGIN erp_reader WITH PASSWORD = ' + QUOTENAME(@pw, ''''); EXEC (@a); END`);
  await pool.request().batch(`USE [${database}]; ${ddl.join('\n')}
    CREATE USER erp_reader FOR LOGIN erp_reader; ALTER ROLE db_datareader ADD MEMBER erp_reader;`);
  console.log(`[erp-relay] ${database}: ${ddl.length} tables, read-only user erp_reader`);
} finally { await pool.close(); }
