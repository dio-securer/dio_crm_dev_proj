// F13b-1: the structure check of the ERP relay DB, before any row is read: who the account is allowed to be (read-only is
// expected), what server it is (OPENJSON and others depend on the version), and the real tables against the documents.
// The report carries names and counts only: no address, account, password or row content.
import { compareRelaySchema } from '@dio-crm/engine';
import type { RelaySchemaReport } from '@dio-crm/engine';
import type { RelayDb, RelayKey, RelayPermissions, RelayServer } from './relay-db.tsql';
import { expectedRelayTables } from './relay-tables';

export interface RelayCheckReport {
  verdict: 'PASS' | 'FAIL'; readOnly: boolean; permissions: RelayPermissions; server: RelayServer; schema: RelaySchemaReport;
  keys: Record<string, RelayKey[]>; withoutKey: string[]; notes: string[];
}

type Db = Pick<RelayDb, 'permissions' | 'server' | 'columns' | 'keys'>;

export async function checkRelay(db: Db): Promise<RelayCheckReport> {
  const permissions = await db.permissions();
  const server = await db.server();
  const schema = compareRelaySchema(expectedRelayTables(), await db.columns());
  const expected = Object.keys(expectedRelayTables());
  const found = await db.keys();
  const keys: Record<string, RelayKey[]> = {};
  for (const t of expected) {
    const own = found.filter(k => k.table.toLowerCase() === t.toLowerCase());
    if (own.length) keys[t] = own;
  }
  const withoutKey = expected.filter(t => !keys[t] && !schema.missingTables.includes(t));
  const readOnly = !permissions.insert && !permissions.update && !permissions.delete && !permissions.owner;
  const notes: string[] = [];
  if (!permissions.select) notes.push('the account cannot read (SELECT) in this database');
  if (!readOnly) notes.push('the account can write; the worker still only reads until the switch-over day');
  if (schema.missingTables.length) notes.push(`${schema.missingTables.length} documented tables are not in the database`);
  if (schema.missingColumns.length) notes.push(`${schema.missingColumns.length} documented columns are not in their tables`);
  if (schema.typeDiffs.length + schema.nullDiffs.length) notes.push('some column types or NULL rules differ from the documents');
  if (withoutKey.length) notes.push(`${withoutKey.length} tables have no primary or unique key; their row key is decided from the columns`);
  const verdict = permissions.select && !schema.missingTables.length && !schema.missingColumns.length ? 'PASS' : 'FAIL';
  return { verdict, readOnly, permissions, server, schema, keys, withoutKey, notes };
}
