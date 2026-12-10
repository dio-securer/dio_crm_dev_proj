// F13b-1: the relay tables the documents describe, in the form the structure check compares (compareRelaySchema).
import type { ExpectedTables } from '@dio-crm/engine';
import { RECEIVE_TABLES } from './expected-receive-tables';
import { REQUEST_TABLES } from './expected-request-tables';

/** `name type` or `name type !` (NOT NULL), comma separated; a type may hold a comma inside its brackets. */
export function columnsOf(text: string): ExpectedTables[string]['columns'] {
  return text.split(/,\s*(?![^(]*\))/).map(s => s.trim()).filter(Boolean).map(part => {
    const [name, type, bang] = part.split(/\s+/);
    if (!name || !type || (bang !== undefined && bang !== '!')) throw new Error(`bad relay column: ${part}`);
    return { name, type, nullable: bang !== '!' };
  });
}

export function expectedRelayTables(): ExpectedTables {
  const all: ExpectedTables = {};
  for (const [table, t] of Object.entries({ ...RECEIVE_TABLES, ...REQUEST_TABLES })) all[table] = { interface: t.interface, columns: columnsOf(t.columns) };
  return all;
}
