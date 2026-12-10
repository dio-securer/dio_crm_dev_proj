// Records of metadata objects (F2-4): the shapes shared by the write checks and the data layer. No IO here.
export type RecordValue = string | number | boolean | null;
export type WriteMode = 'create' | 'update';

export type RecordErrorCode =
  | 'NOT_OBJECT' | 'EMPTY' | 'UNKNOWN_FIELD' | 'DUPLICATE_FIELD' | 'SYSTEM_FIELD' | 'READ_ONLY_FIELD'
  | 'NOT_PERMITTED' | 'REQUIRED' | 'TYPE' | 'TOO_LONG' | 'OUT_OF_RANGE' | 'BAD_ENUM'
  /** A text that does not match the field's input format (F10-1). */
  | 'BAD_FORMAT'
  /** A linked choice that is not a child of the value of the field above it (F10-2). */
  | 'PARENT_MISMATCH'
  /** A `format: user` value that is not an active user of the company (F10-3). */
  | 'USER_NOT_FOUND'
  /** A reference value that points at no record the actor can see (F3-6). */
  | 'NOT_FOUND'
  /** A reference value whose record does not meet the field's `referenceFilter` (F16-5), e.g. a contract that cannot take orders. */
  | 'NOT_ALLOWED'
  /** The state field of an active workflow, written directly instead of through a transition's action (F4-2). */
  | 'STATE_CHANGE_NEEDS_ACTION'
  /** An admin rule (F7) refused the write (a required or read-only effect) or turned the action off; `rule` names it. */
  | 'RULE_REQUIRED' | 'RULE_READ_ONLY' | 'RULE_ACTION_OFF'
  /** A hidden (deprecated) field was given a value (F8). */
  | 'FIELD_RETIRED'
  /** A delete refused because a row still points at the record (F11); `field` is `<child object>.<reference field>`. */
  | 'REFERENCED'
  /** Another record of the company holds the same values in a `uniqueKeys` group (F17-2); one error per field of the group. */
  | 'DUPLICATE';
/** `record` (F10-5): the record a many-record change stopped at. */
export interface RecordError { code: RecordErrorCode; field?: string; rule?: string; record?: string }

export type WriteCheck =
  | { ok: true; values: Record<string, RecordValue> }
  | { ok: false; errors: RecordError[] };

/** System fields the data layer fills itself; every other system field is never written through the API. */
export const MANAGED_FIELDS: readonly string[] = ['created_at', 'created_by', 'updated_at', 'updated_by'];
export const TEXT_DEFAULT_MAX = 4000;
export const CODE_MAX = 100;
export { DECIMAL_DEFAULT } from '@dio-crm/contracts/metadata';
