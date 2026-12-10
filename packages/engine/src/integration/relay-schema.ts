// F13b-1: the relay DB (SQL Server) structure check. The interface documents describe each relay table's columns; the
// worker reads INFORMATION_SCHEMA and this compares the two, so a table changed after the documents is seen before any
// row is read. Pure: no database here.

/** One column as INFORMATION_SCHEMA.COLUMNS gives it (length -1 = max). */
export interface RelayColumn {
  table: string; column: string; type: string;
  length: number | null; precision: number | null; scale: number | null; nullable: boolean;
}
export interface ExpectedColumn { name: string; type: string; nullable: boolean }
export type ExpectedTables = Record<string, { interface?: string; columns: ExpectedColumn[] }>;
export interface TypeDiff { column: string; expected: string; actual: string }
export interface NullDiff { column: string; expected: boolean; actual: boolean }
export interface RelaySchemaReport {
  tables: number; missingTables: string[]; missingColumns: string[]; extraColumns: string[]; typeDiffs: TypeDiff[]; nullDiffs: NullDiff[];
}

const SIZED = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'binary', 'varbinary']);
const SCALED = new Set(['decimal', 'numeric']);

/** A column type written the way the documents write it: varchar(20), nvarchar(max), decimal(18,6), datetime. */
export function sqlTypeOf(c: RelayColumn): string {
  const t = c.type.toLowerCase();
  if (SIZED.has(t)) return `${t}(${c.length === -1 ? 'max' : c.length})`;
  if (SCALED.has(t)) return `${t}(${c.precision},${c.scale})`;
  return t;
}

const loose = (t: string) => t.toLowerCase().replace(/\s+/g, '');
const key = (s: string) => s.toLowerCase();

export function compareRelaySchema(expected: ExpectedTables, actual: RelayColumn[]): RelaySchemaReport {
  const byTable = new Map<string, Map<string, RelayColumn>>();
  for (const c of actual) {
    const cols = byTable.get(key(c.table)) ?? new Map<string, RelayColumn>();
    cols.set(key(c.column), c);
    byTable.set(key(c.table), cols);
  }
  const r: RelaySchemaReport = { tables: 0, missingTables: [], missingColumns: [], extraColumns: [], typeDiffs: [], nullDiffs: [] };
  for (const table of Object.keys(expected).sort()) {
    const cols = byTable.get(key(table));
    if (!cols) { r.missingTables.push(table); continue; }
    r.tables += 1;
    const named = new Set<string>();
    for (const e of [...expected[table].columns].sort((a, b) => a.name.localeCompare(b.name))) {
      const at = `${table}.${e.name}`;
      named.add(key(e.name));
      const c = cols.get(key(e.name));
      if (!c) { r.missingColumns.push(at); continue; }
      const real = sqlTypeOf(c);
      if (loose(e.type) !== real) r.typeDiffs.push({ column: at, expected: loose(e.type), actual: real });
      if (e.nullable !== c.nullable) r.nullDiffs.push({ column: at, expected: e.nullable, actual: c.nullable });
    }
    for (const c of [...cols.values()].sort((a, b) => a.column.localeCompare(b.column))) {
      if (!named.has(key(c.column))) r.extraColumns.push(`${table}.${c.column}`);
    }
  }
  return r;
}
