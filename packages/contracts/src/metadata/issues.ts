// The issue code table: one row per code with its severity. The documentation table in docs/framework/metamodel.md
// is rendered from this table (renderIssueCodeTable) and a test fails when the two differ.
import { CODE_TABLE_HEADER, ISSUE_MESSAGES } from './messages';

export type Severity = 'error' | 'warning';
export type IssueCode = keyof typeof ISSUE_MESSAGES;
/** `data` carries the structured values of a widening (D07 / D08 / D09), so a declaration never has to be read out of the message. */
export type IssueData = Record<string, string | number | string[]>;
export interface Issue { code: IssueCode; severity: Severity; path: string; message: string; data?: IssueData }

export const ISSUE_CODES: Record<IssueCode, { severity: Severity; check: string }> = {
  A01_ACTION_UNKNOWN_INPUT: { severity: 'error', check: 'validateBundle' },
  A02_ACTION_UNKNOWN_STEP: { severity: 'error', check: 'validateBundle' },
  A03_ACTION_VALUE_TYPE: { severity: 'error', check: 'validateBundle' },
  A04_ACTION_SYSTEM_FIELD: { severity: 'error', check: 'validateBundle' },
  A05_ACTION_SKIP_INPUT: { severity: 'error', check: 'validateBundle' },
  A06_ACTION_WITHIN: { severity: 'error', check: 'validateBundle' },
  B01_APPROVAL_NOT_TRANSITION: { severity: 'error', check: 'validateBundle' },
  B02_APPROVAL_UNKNOWN_ROUTE: { severity: 'error', check: 'validateBundle' },
  B03_APPROVAL_UNSUPPORTED: { severity: 'error', check: 'validateBundle' },
  B04_APPROVAL_PRIORITY_TIE: { severity: 'error', check: 'validateBundle' },
  B05_APPROVAL_FIRST_STEP: { severity: 'error', check: 'validateBundle' },
  N01_NOTIFICATION_UNKNOWN_EVENT: { severity: 'error', check: 'validateBundle' },
  N02_NOTIFICATION_RECIPIENT: { severity: 'error', check: 'validateBundle' },
  N03_NOTIFICATION_UNSUPPORTED: { severity: 'error', check: 'validateBundle' },
  W01_WORKFLOW_ACTION_STATE: { severity: 'error', check: 'validateBundle' },
  W02_WORKFLOW_NO_STATE_FIELD: { severity: 'error', check: 'validateBundle' },
  W03_WORKFLOW_STATES_CODES: { severity: 'error', check: 'validateBundle' },
  W04_WORKFLOW_UNREACHABLE: { severity: 'warning', check: 'validateBundle' },
  W05_WORKFLOW_ACTION_OUTSIDE: { severity: 'error', check: 'validateBundle' },
  W06_WORKFLOW_CREATE_STATE: { severity: 'error', check: 'validateBundle' },
  W10_STATE_DETAIL: { severity: 'error', check: 'validateBundle' },
  M01_SCHEMA_INVALID: { severity: 'error', check: 'validateBundle' },
  M02_OVERLAY_INVALID: { severity: 'error', check: 'validateBundle' },
  M03_OVERLAY_TARGET_MISSING: { severity: 'error', check: 'validateBundle' },
  R01_UNKNOWN_ENTITY: { severity: 'error', check: 'validateBundle' },
  R02_UNKNOWN_FIELD: { severity: 'error', check: 'validateBundle' },
  R03_UNKNOWN_SECTION: { severity: 'error', check: 'validateBundle' },
  R03_UNKNOWN_TAB: { severity: 'error', check: 'validateBundle' },
  R04_MISSING_TRANSLATION: { severity: 'error', check: 'validateBundle' },
  R05_UNKNOWN_CODE_GROUP: { severity: 'error', check: 'validateBundle' },
  R06_UNKNOWN_REFERENCE_OBJECT: { severity: 'error', check: 'validateBundle' },
  R07_UNKNOWN_ACTION: { severity: 'error', check: 'validateBundle' },
  R07_UNKNOWN_FEATURE: { severity: 'error', check: 'validateBundle' },
  R07_UNKNOWN_PERMISSION: { severity: 'error', check: 'validateBundle' },
  R07_UNKNOWN_STATE: { severity: 'error', check: 'validateBundle' },
  R07_UNKNOWN_MENU_PARENT: { severity: 'error', check: 'validateBundle' },
  R08_DUPLICATE_KEY: { severity: 'error', check: 'validateBundle' },
  R09_REPLACED_BY_MISSING: { severity: 'error', check: 'validateBundle' },
  R09_REPLACED_BY_DEPRECATED: { severity: 'error', check: 'validateBundle' },
  R09_DEPRECATED_REQUIRED: { severity: 'error', check: 'validateBundle' },
  R09_DEPRECATED_USE: { severity: 'warning', check: 'validateBundle' },
  R09_ALIAS_USE: { severity: 'warning', check: 'validateBundle' },
  R10_OPTION_NOT_ALLOWED: { severity: 'error', check: 'validateBundle' },
  R10_DECIMAL_SCALE: { severity: 'error', check: 'validateBundle' },
  R10_RANGE_ORDER: { severity: 'error', check: 'validateBundle' },
  C10_PARENT: { severity: 'error', check: 'validateBundle' },
  C11_FORMULA: { severity: 'error', check: 'validateBundle' },
  C12_ROLLUP: { severity: 'error', check: 'validateBundle' },
  C13_LINES: { severity: 'error', check: 'validateBundle' },
  C14_REFERENCE_FILTER: { severity: 'error', check: 'validateBundle' },
  C15_SETTING: { severity: 'error', check: 'validateBundle' },
  C16_UNIQUE_KEY: { severity: 'error', check: 'validateBundle' },
  R10_ENUM_NEEDS_GROUP: { severity: 'error', check: 'validateBundle' },
  R10_REFERENCE_NEEDS_OBJECT: { severity: 'error', check: 'validateBundle' },
  R10_OPERATOR_TYPE: { severity: 'error', check: 'validateBundle' },
  R10_REQUIRED_HIDDEN: { severity: 'error', check: 'validateBundle' },
  R11_ACCESS_FIELD_TYPE: { severity: 'error', check: 'validateBundle' },
  R11_ACCESS_NONE_MIXED: { severity: 'error', check: 'validateBundle' },
  R11_ACCESS_WHERE: { severity: 'error', check: 'validateBundle' },
  R11_FILES: { severity: 'error', check: 'validateBundle' },
  R12_TITLE_FIELD_TYPE: { severity: 'error', check: 'validateBundle' },
  R13_MENU_TARGET: { severity: 'error', check: 'validateBundle' },
  R13_MENU_MOBILE_SLOT: { severity: 'error', check: 'validateBundle' },
  R13_MENU_CYCLE: { severity: 'error', check: 'validateBundle' },
  R13_MENU_DEPTH: { severity: 'error', check: 'validateBundle' },
  S01_DUPLICATE_PERMISSION_SET: { severity: 'error', check: 'validateBundle' },
  S02_UNKNOWN_PERMISSION_SET: { severity: 'error', check: 'validateBundle' },
  S03_UNKNOWN_OBJECT: { severity: 'error', check: 'validateBundle' },
  S04_UNKNOWN_FIELD: { severity: 'error', check: 'validateBundle' },
  S05_DUPLICATE_PROFILE: { severity: 'error', check: 'validateBundle' },
  S06_DUPLICATE_ORG_CHART: { severity: 'error', check: 'validateBundle' },
  S07_DUPLICATE_UNIT: { severity: 'error', check: 'validateBundle' },
  S08_UNKNOWN_PARENT: { severity: 'error', check: 'validateBundle' },
  S09_ORG_CYCLE: { severity: 'error', check: 'validateBundle' },
  S10_UNKNOWN_UNIT: { severity: 'error', check: 'validateBundle' },
  S11_DUPLICATE_MEMBER: { severity: 'error', check: 'validateBundle' },
  F01_UNKNOWN_FILE: { severity: 'error', check: 'bundleFromFiles' },
  F02_MISPLACED_FILE: { severity: 'error', check: 'bundleFromFiles' },
  F03_INVALID_JSON: { severity: 'error', check: 'bundleFromFiles' },
  F04_TOO_LARGE: { severity: 'error', check: 'bundleFromFiles' },
  D01_REMOVED_WITHOUT_DEPRECATION: { severity: 'error', check: 'diffBundles' },
  D02_RENAMED_WITHOUT_ALIAS: { severity: 'error', check: 'diffBundles' },
  D03_TYPE_CHANGED: { severity: 'error', check: 'diffBundles' },
  D04_DEPRECATED_NEW_USE: { severity: 'warning', check: 'diffBundles' },
  D05_ACCESS_WIDENED: { severity: 'error', check: 'diffBundles' },
  D06_ALIAS_MERGES_FIELDS: { severity: 'error', check: 'diffBundles' },
  D07_ORG_WIDENED: { severity: 'error', check: 'diffBundles' },
  D08_GRANT_WIDENED: { severity: 'error', check: 'diffBundles' },
  D09_APPROVAL_REMOVED: { severity: 'error', check: 'diffBundles' },
};

export function issue(code: IssueCode, path: string, params: Record<string, string | number | undefined> = {}, data?: IssueData): Issue {
  const message = ISSUE_MESSAGES[code].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? '-'));
  return { code, severity: ISSUE_CODES[code].severity, path, message, ...(data ? { data } : {}) };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Sorted by path, then code, then message, without duplicates: the same input always gives the same list. */
export function sortIssues(list: Issue[]): Issue[] {
  const seen = new Set<string>();
  return [...list].sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code) || cmp(a.message, b.message))
    .filter(i => { const id = `${i.path}\u0000${i.code}\u0000${i.message}`; if (seen.has(id)) return false; seen.add(id); return true; });
}

const cell = (s: string) => s.replace(/\|/g, '\\|');
/** The Markdown table of every code, in code order. docs/framework/metamodel.md holds a copy between markers. */
export function renderIssueCodeTable(): string {
  const rows = (Object.keys(ISSUE_CODES) as IssueCode[]).sort().map(c => `| \`${c}\` | ${ISSUE_CODES[c].severity} | \`${ISSUE_CODES[c].check}\` | ${cell(ISSUE_MESSAGES[c])} |`);
  return [CODE_TABLE_HEADER, '| --- | --- | --- | --- |', ...rows].join('\n');
}
