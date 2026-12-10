// F13b-1: the structure check of the ERP relay DB, before any row is read: who the account is allowed to be (read-only is
// expected), what server it is (OPENJSON and others depend on the version), and the real tables against the documents.
// The report carries names and counts only: no address, account, password or row content.
import { compareRelaySchema } from '@dio-crm/engine';
import type { RelaySchemaReport } from '@dio-crm/engine';
import type { RelayDb, RelayKey, RelayPermissions, RelayServer } from './relay-db.tsql';
import { KNOWN_EXTRA_COLUMNS, KNOWN_MISSING_COLUMNS, KNOWN_MISSING_TABLES, KNOWN_NULL_FLIPS, KNOWN_TYPES } from './relay-known';
import { expectedRelayTables } from './relay-tables';

export interface RelayCheckReport {
  verdict: 'PASS' | 'FAIL'; readOnly: boolean; permissions: RelayPermissions; server: RelayServer; schema: RelaySchemaReport; known: number;
  keys: Record<string, RelayKey[]>; withoutKey: string[]; notes: string[];
}

/** Leaves out the differences already seen on 158 and accepted (relay-known.ts); counts them. */
export function withoutKnown(all: RelaySchemaReport): { schema: RelaySchemaReport; known: number } {
  const tables = new Set(KNOWN_MISSING_TABLES), missing = new Set(KNOWN_MISSING_COLUMNS), extra = new Set(KNOWN_EXTRA_COLUMNS), flips = new Set(KNOWN_NULL_FLIPS);
  const schema: RelaySchemaReport = {
    tables: all.tables,
    missingTables: all.missingTables.filter(t => !tables.has(t)),
    missingColumns: all.missingColumns.filter(c => !missing.has(c)),
    extraColumns: all.extraColumns.filter(c => !extra.has(c)),
    typeDiffs: all.typeDiffs.filter(d => KNOWN_TYPES[d.column] !== d.actual),
    nullDiffs: all.nullDiffs.filter(d => !flips.has(d.column)),
  };
  const size = (r: RelaySchemaReport) => r.missingTables.length + r.missingColumns.length + r.extraColumns.length + r.typeDiffs.length + r.nullDiffs.length;
  return { schema, known: size(all) - size(schema) };
}

type Db = Pick<RelayDb, 'permissions' | 'server' | 'columns' | 'keys'>;

export async function checkRelay(db: Db): Promise<RelayCheckReport> {
  const permissions = await db.permissions();
  const server = await db.server();
  const all = compareRelaySchema(expectedRelayTables(), await db.columns());
  const { schema, known } = withoutKnown(all);
  const expected = Object.keys(expectedRelayTables());
  const found = await db.keys();
  const keys: Record<string, RelayKey[]> = {};
  for (const t of expected) {
    const own = found.filter(k => k.table.toLowerCase() === t.toLowerCase());
    if (own.length) keys[t] = own;
  }
  const withoutKey = expected.filter(t => !keys[t] && !all.missingTables.includes(t));
  const readOnly = !permissions.insert && !permissions.update && !permissions.delete && !permissions.owner;
  const notes: string[] = [];
  if (!permissions.select) notes.push('the account cannot read (SELECT) in this database');
  if (!readOnly) notes.push('the account can write; the worker still only reads until the switch-over day');
  if (schema.missingTables.length) notes.push(`${schema.missingTables.length} documented tables are not in the database`);
  if (schema.missingColumns.length) notes.push(`${schema.missingColumns.length} documented columns are not in their tables`);
  if (schema.extraColumns.length) notes.push(`${schema.extraColumns.length} columns are not in the documents`);
  if (schema.typeDiffs.length + schema.nullDiffs.length) notes.push('some column types or NULL rules differ from the documents');
  if (withoutKey.length) notes.push(`${withoutKey.length} tables have no primary or unique key; their row key is decided from the columns`);
  const verdict = permissions.select && !schema.missingTables.length && !schema.missingColumns.length ? 'PASS' : 'FAIL';
  return { verdict, readOnly, permissions, server, schema, known, keys, withoutKey, notes };
}
