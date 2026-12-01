// Moving old records into engine objects (F9-2, docs/framework/design/F9-migration.md). Pure; the backend runs it.
export { LEAD_MIGRATION_MAP, MIGRATION_MAPS } from './map';
export type { ColumnConvert, ColumnMap, MigrationMap, MigrationNoteCode } from './map';
export { mapRow, importCheck, fingerprintOf, decideRow, changedValues } from './rows';
export type { ImportError, ImportErrorCode, OldRow, RowOutcome, RowFacts } from './rows';
export { migrationReport, migrationClean } from './report';
export type { MigrationReport, RowResult } from './report';
