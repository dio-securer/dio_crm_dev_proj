// The field editor's change list (F8-1, docs/framework/design/F8-fields.md §2, §5): its shapes, and the checks of one change's
// own values (keys, labels, choices, lengths). What a change may do to the published field is checked in field-edit.ts.
// The editor screen and `pnpm crm add-field` send the same list.
import { COMPANY_CODE, FIELD_FORMATS, RANGE_TYPES, REQUIRED_LOCALES } from '@dio-crm/contracts/metadata';
import type { FieldFormat } from '@dio-crm/contracts/metadata';

/** Types a field can be added with. `reference` needs a target and its access checks: not in F8. */
export const EDITABLE_TYPES: readonly string[] = ['text', 'integer', 'decimal', 'date', 'datetime', 'boolean', 'enum'];
export const FIELD_KEY = /^[a-z][a-z0-9_]{0,59}$/;
export const OPTION_CODE = /^[A-Z][A-Z0-9_]{0,49}$/;
export const MAX_LABEL = 100;
export const MAX_CHANGES = 50;
export const MAX_OPTIONS = 100;
export const TEXT_MAX = 4000;

export type Labels = Record<string, string>;
export interface OptionInput { code: string; labels: Labels; active?: boolean }
export interface Placement { screen: string; section: string }
/** `companyCodes` (F13-3): the companies that use the field; absent: the creating company (the editor), or every company. */
export interface NewField { key: string; type: string; required?: boolean; maxLength?: number; precision?: number; scale?: number; format?: FieldFormat; min?: number; max?: number; companyCodes?: string[] }
/** F10-1: the input format and range of a field; null takes it away. Only new saves are checked, so stored values stay valid. */
export interface CheckInput { format?: FieldFormat | null; min?: number | null; max?: number | null }
export type FieldChange =
  | { op: 'add'; field: NewField; labels: Labels; options?: OptionInput[]; place?: Placement[] }
  | { op: 'label'; key: string; labels: Labels }
  | { op: 'optional'; key: string }
  | { op: 'length'; key: string; maxLength: number | null }
  | { op: 'options'; key: string; options: OptionInput[] }
  | { op: 'hide'; key: string }
  | { op: 'show'; key: string }
  | ({ op: 'check'; key: string } & CheckInput)
  /** F10-3: a text field becomes a choice; its stored values must all be codes of the group (checked against the data on stage). */
  | { op: 'type'; key: string; to: 'enum'; group?: string; options?: OptionInput[] }
  /** F13-3: the companies that use the field (empty: every company). Only the screens change; stored values stay. */
  | { op: 'companies'; key: string; companyCodes: string[] };
export const FIELD_OPS: readonly string[] = ['add', 'label', 'optional', 'length', 'options', 'hide', 'show', 'check', 'type', 'companies'];

export type FieldRefusalReason =
  | 'SCHEMA' | 'NOT_FOUND' | 'KEY' | 'KEY_TAKEN' | 'TYPE' | 'LABEL' | 'TWICE' | 'SYSTEM' | 'NOT_REQUIRED' | 'LENGTH' | 'DECIMAL'
  | 'NOT_ENUM' | 'OPTIONS_EMPTY' | 'OPTION_CODE' | 'OPTION_REMOVED' | 'OPTIONS_WORKFLOW' | 'PLACE' | 'REQUIRED_HIDE' | 'IN_USE'
  | 'HIDDEN' | 'NOT_HIDDEN'
  /** F10-1: a format on a field that is not text, or a range that is not on a number or has min above max. */
  | 'FORMAT' | 'RANGE'
  /** F10-3: only text to enum, with either an existing code group or new choices; stored values that are not codes. */
  | 'TYPE_CHANGE' | 'TYPE_CHANGE_DATA'
  /** A note, not a refusal: the choices belong to a code group other fields use too. */
  | 'SHARED_CODES'
  /** F11-4: a code group the code editor only shows (workflow states, regions, groups below another group). */
  | 'CODES_READ_ONLY'
  /** F13-3: a company list that is not a list of company codes. */
  | 'COMPANIES';
export interface FieldRefusal { path: string; reason: FieldRefusalReason; detail?: string }

export const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Labels in every required locale, trimmed; undefined when one is missing, empty or too long. */
export function labelsOf(v: unknown): Labels | undefined {
  if (!isPlain(v)) return undefined;
  const out: Labels = {};
  for (const l of REQUIRED_LOCALES) {
    const t = typeof v[l] === 'string' ? (v[l] as string).trim() : '';
    if (!t || t.length > MAX_LABEL) return undefined;
    out[l] = t;
  }
  return out;
}

/** A choice list: codes upper snake and unique, labels in every locale. Refusals go to `refuse`. */
export function optionsOf(v: unknown, path: string, refuse: (path: string, reason: FieldRefusalReason, detail?: string) => void): OptionInput[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_OPTIONS) { refuse(path, 'SCHEMA'); return undefined; }
  if (!v.length) { refuse(path, 'OPTIONS_EMPTY'); return undefined; }
  const out: OptionInput[] = [], codes = new Set<string>();
  let ok = true;
  v.forEach((o, i) => {
    const p = `${path}[#${i}]`;
    if (!isPlain(o) || typeof o.code !== 'string' || !OPTION_CODE.test(o.code) || codes.has(o.code)) { refuse(p, 'OPTION_CODE', isPlain(o) && typeof o.code === 'string' ? o.code : undefined); ok = false; return; }
    codes.add(o.code);
    const labels = labelsOf(o.labels);
    if (!labels) { refuse(`${p}/labels`, 'LABEL'); ok = false; return; }
    if (o.active !== undefined && typeof o.active !== 'boolean') { refuse(`${p}/active`, 'SCHEMA'); ok = false; return; }
    out.push({ code: o.code, labels, active: o.active !== false });
  });
  return ok ? out : undefined;
}

/** A new field's own values: key, type, and the options its type allows. */
export function newFieldOf(v: unknown, path: string, refuse: (path: string, reason: FieldRefusalReason, detail?: string) => void): NewField | undefined {
  if (!isPlain(v)) { refuse(path, 'SCHEMA'); return undefined; }
  const known = ['key', 'type', 'required', 'maxLength', 'precision', 'scale', 'format', 'min', 'max', 'companyCodes'];
  const extra = Object.keys(v).find(k => !known.includes(k));
  if (extra) { refuse(`${path}/${extra}`, 'SCHEMA'); return undefined; }
  const { key, type, required, maxLength, precision, scale } = v;
  let ok = true;
  if (typeof key !== 'string' || !FIELD_KEY.test(key) || key.startsWith('x_')) { refuse(`${path}/key`, 'KEY'); ok = false; }
  if (typeof type !== 'string' || !EDITABLE_TYPES.includes(type)) { refuse(`${path}/type`, 'TYPE'); ok = false; }
  if (required !== undefined && typeof required !== 'boolean') { refuse(`${path}/required`, 'SCHEMA'); ok = false; }
  if (maxLength !== undefined && (type !== 'text' || !isInt(maxLength, 1, TEXT_MAX))) { refuse(`${path}/maxLength`, 'LENGTH'); ok = false; }
  for (const [name, value, max] of [['precision', precision, 38], ['scale', scale, 18]] as const) {
    if (value !== undefined && (type !== 'decimal' || !isInt(value, name === 'scale' ? 0 : 1, max))) { refuse(`${path}/${name}`, 'DECIMAL'); ok = false; }
  }
  const check = checkOf(type as string, v, path, refuse);
  if (!check) ok = false;
  const companies = v.companyCodes === undefined ? undefined : companiesOf(v.companyCodes);
  if (v.companyCodes !== undefined && !companies) { refuse(`${path}/companyCodes`, 'COMPANIES'); ok = false; }
  if (!ok || !check) return undefined;
  return { key: key as string, type: type as string, required: required === true,
    ...(check.format ? { format: check.format } : {}), ...(typeof check.min === 'number' ? { min: check.min } : {}), ...(typeof check.max === 'number' ? { max: check.max } : {}),
    ...(maxLength !== undefined ? { maxLength: maxLength as number } : {}),
    ...(precision !== undefined ? { precision: precision as number } : {}), ...(scale !== undefined ? { scale: scale as number } : {}),
    ...(companies ? { companyCodes: companies } : {}) };
}

/** F13-3: company codes, sorted and unique; undefined when not a list of codes. An empty list means every company. */
export function companiesOf(v: unknown): string[] | undefined {
  if (!Array.isArray(v) || v.length > 500 || !v.every(c => typeof c === 'string' && COMPANY_CODE.test(c))) return undefined;
  return [...new Set(v as string[])].sort();
}

export function lengthOf(v: unknown): number | null | undefined {
  return v === null ? null : isInt(v, 1, TEXT_MAX) ? v : undefined;
}

/** F10-1: the format and range of a field of `type`, from `v` (absent keys stay absent, null clears). */
export function checkOf(type: string, v: Record<string, unknown>, path: string, refuse: (path: string, reason: FieldRefusalReason, detail?: string) => void, was: { min?: number; max?: number } = {}): CheckInput | undefined {
  const out: CheckInput = {};
  if (v.format !== undefined) {
    if (v.format !== null && (type !== 'text' || typeof v.format !== 'string' || !(FIELD_FORMATS as readonly string[]).includes(v.format))) { refuse(`${path}/format`, 'FORMAT'); return undefined; }
    out.format = v.format as FieldFormat | null;
  }
  for (const name of ['min', 'max'] as const) {
    const value = v[name];
    if (value === undefined) continue;
    if (value !== null && (!RANGE_TYPES.includes(type) || typeof value !== 'number' || !Number.isFinite(value))) { refuse(`${path}/${name}`, 'RANGE'); return undefined; }
    out[name] = value as number | null;
  }
  const min = out.min === undefined ? was.min : out.min ?? undefined, max = out.max === undefined ? was.max : out.max ?? undefined;
  if (min !== undefined && max !== undefined && min > max) { refuse(`${path}/min`, 'RANGE'); return undefined; }
  return out;
}
