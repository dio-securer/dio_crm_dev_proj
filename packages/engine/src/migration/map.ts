// Moving old records into engine objects (F9-2, docs/framework/design/F9-migration.md): which old column goes to which
// engine field. The old tables are this repository's own (database/migrations), not a company's setting, so the map is a
// constant here (design decision 1). Pure data; the backend reads the old rows and writes the engine records.

/**
 * How one old value becomes an engine value. `owner`: an old user number, looked up as the user's public id. `code`: old
 * text matched to a code of the field's group (codes.ts); text that matches nothing goes to `fallback.field`, and the field
 * takes `fallback.code` (or stays empty).
 */
export type ColumnConvert = 'text' | 'bit' | 'date' | 'owner' | 'code';
export interface ColumnMap {
  readonly source: string; readonly field: string; readonly convert: ColumnConvert;
  readonly fallback?: { readonly field?: string; readonly code?: string };
}
export interface MigrationMap {
  readonly object: string;
  readonly sourceTable: string;
  /** The old column that names a row for good (the link table keeps it). */
  readonly sourceKey: string;
  /** The old column that marks a deleted row (skipped). */
  readonly deletedColumn: string;
  /** The old column that orders the rows (read in batches after the last one seen). */
  readonly orderColumn: string;
  /** The engine field shown as the row's name in the report. */
  readonly nameField: string;
  readonly columns: readonly ColumnMap[];
  /** Old columns left out on purpose, with the reason (the report lists them). */
  readonly left: readonly { readonly source: string; readonly reason: string }[];
  /** A state whose engine links are not filled (their targets are not moved yet): such rows get this note. */
  readonly linkState?: { readonly value: string; readonly note: MigrationNoteCode };
}

export type MigrationNoteCode = 'OWNER_UNKNOWN' | 'CONVERTED_LINK_DROPPED' | 'RULE_REQUIRED' | `CODE_UNMATCHED ${string}`;

const same = (names: readonly string[]): ColumnMap[] => names.map(n => ({ source: n, field: n, convert: 'text' as const }));

/** dbo.crm_lead (002, 016) -> engine lead (F9 design §2). */
export const LEAD_MIGRATION_MAP: MigrationMap = {
  object: 'lead',
  sourceTable: 'crm_lead',
  sourceKey: 'public_id',
  deletedColumn: 'deleted_yn',
  orderColumn: 'lead_id',
  nameField: 'hospital_name',
  columns: [
    ...same(['hospital_name', 'status', 'phone', 'address', 'business_no', 'keyman_mobile', 'keyman_email', 'lead_source', 'eupmyeondong']),
    // F10-6: these were text and are choices now. The full address stays in `address`, so an unmatched region is only left empty.
    { source: 'sido', field: 'sido', convert: 'code' },
    { source: 'sigungu', field: 'sigungu', convert: 'code' },
    { source: 'keyman_type', field: 'keyman_type', convert: 'code', fallback: { field: 'keyman_note' } },
    { source: 'main_system', field: 'main_system', convert: 'code', fallback: { field: 'system_note' } },
    { source: 'sub_system', field: 'sub_system', convert: 'code', fallback: { field: 'system_note' } },
    { source: 'keyman_name', field: 'keyman_surname', convert: 'text' },
    { source: 'school', field: 'keyman_school', convert: 'text' },
    { source: 'cohort', field: 'keyman_class_year', convert: 'text' },
    { source: 'major', field: 'keyman_major', convert: 'text' },
    { source: 'contact_exclude_reason', field: 'exclusion_reason', convert: 'code', fallback: { field: 'exclusion_detail', code: 'OTHER' } },
    { source: 'hira_sync_exclude_yn', field: 'hira_sync_exclude_yn', convert: 'bit' },
    { source: 'open_date', field: 'open_date', convert: 'date' },
    { source: 'owner_user_id', field: 'owner_name', convert: 'owner' },
  ],
  left: [
    { source: 'latitude', reason: 'IDENTIFYING' }, { source: 'longitude', reason: 'IDENTIFYING' },
    { source: 'provider_no', reason: 'IDENTIFYING' }, { source: 'encrypted_provider_no', reason: 'IDENTIFYING' },
    { source: 'hira_source_version', reason: 'HIRA_LINK' }, { source: 'hira_source_hash', reason: 'HIRA_LINK' },
    { source: 'converted_at', reason: 'NOT_MOVED_YET' }, { source: 'converted_by', reason: 'NOT_MOVED_YET' },
  ],
  linkState: { value: 'CONVERTED', note: 'CONVERTED_LINK_DROPPED' },
};

/** The maps by engine object. */
export const MIGRATION_MAPS: Readonly<Record<string, MigrationMap>> = { lead: LEAD_MIGRATION_MAP };
