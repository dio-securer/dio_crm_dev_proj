// Engine actions (F3-6, docs/framework/design/F3-conversion.md): the pure part. Finds an action with steps, checks the
// user's inputs, decides whether the action may run on a record, and turns a step's value sources into values.
// The data layer runs the steps in one transaction (backend); nothing here does IO.
import type { ActionValueSource, EngineAction, FieldDef } from '@dio-crm/contracts/metadata';
import { featureOnFor } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import type { FieldAccessOf } from '../security/permissions';
import { checkValue } from './values';
import { RecordError, RecordValue } from './types';

export type ActionInputs = Record<string, RecordValue>;
export interface ActionError { code: 'UNKNOWN_INPUT' | 'REQUIRED' | 'TYPE' | 'TOO_LONG' | 'BAD_ENUM' | 'NOT_OBJECT'; input?: string }

/** The action with steps, or undefined (an admin action without steps is not an engine action). */
export function engineAction(model: RuntimeModel, objectKey: string, actionKey: string): EngineAction | undefined {
  const a = model.object(objectKey)?.actions?.actions.find(x => x.key === actionKey);
  return a && a.enabled && a.steps?.length ? a : undefined;
}

/**
 * The action's feature (features.json) is on. A feature that is missing counts as off (closed). F16-2: with a company,
 * also for that company (`companyCodes`, `exceptCompanyCodes`); without one, on wherever it is switched on at all.
 */
export function actionFeatureOn(model: RuntimeModel, action: Pick<EngineAction, 'featureKey'>, companyCode?: string): boolean {
  if (companyCode !== undefined) return featureOnFor(model.bundle.features, action.featureKey, companyCode);
  return (model.bundle.features?.items ?? []).some(f => f.key === action.featureKey && f.enabled);
}

/** Every record field a step reads from the record the action runs on (`from: self`, also inside `otherwise`). */
export function selfFieldsRead(action: EngineAction): string[] {
  const out = new Set<string>();
  const walk = (src: ActionValueSource | undefined): void => {
    if (!src) return;
    if (src.from === 'self') out.add(src.field);
    else if (src.from === 'input') walk(src.otherwise);
  };
  for (const step of action.steps ?? []) for (const src of Object.values(step.values)) walk(src);
  return [...out].sort();
}

/** Whether the value of `src` comes from what the user typed (an input), so a record id in it must be checked. */
export function fromInput(src: ActionValueSource, inputs: ActionInputs): boolean {
  if (src.from !== 'input') return false;
  const v = inputs[src.input];
  return v !== null && v !== undefined ? true : src.otherwise ? fromInput(src.otherwise, inputs) : false;
}

const ID = /^[1-9][0-9]{0,17}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A real calendar day written YYYY-MM-DD. */
function isDay(text: string): boolean {
  const m = DAY.exec(text);
  if (!m) return false;
  const at = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return at.getUTCFullYear() === +m[1] && at.getUTCMonth() === +m[2] - 1 && at.getUTCDate() === +m[3];
}
/** An ISO date-time with a time zone (Z or ±hh:mm), as the canonical UTC text; undefined otherwise. */
function isoTime(text: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(text)) return undefined;
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
}
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** The user's inputs: known keys only, reference inputs as record ids, text within its length. Every error is reported. */
/** `codes` (F10-6): the active codes of a code group, for `enum` inputs; without it an enum input is refused. */
export function checkActionInputs(action: EngineAction, body: unknown, codes?: (group: string) => readonly string[]): { ok: true; inputs: ActionInputs } | { ok: false; errors: ActionError[] } {
  if (body !== undefined && body !== null && !isPlain(body)) return { ok: false, errors: [{ code: 'NOT_OBJECT' }] };
  const given = (body ?? {}) as Record<string, unknown>, errors: ActionError[] = [], inputs: ActionInputs = {};
  const defs = action.inputs ?? [];
  for (const k of Object.keys(given)) if (!defs.some(d => d.key === k)) errors.push({ code: 'UNKNOWN_INPUT', input: k });
  for (const d of defs) {
    const raw = typeof given[d.key] === 'string' ? (given[d.key] as string).trim() : given[d.key];
    // Blank after trimming counts as empty, so a required reason of only spaces is refused (as the old lead rules do).
    if (raw === undefined || raw === null || raw === '') { if (d.required) errors.push({ code: 'REQUIRED', input: d.key }); inputs[d.key] = null; continue; }
    if (d.type === 'boolean') {
      // F11-1: true / false, also as the text a form sends.
      const flag = raw === true || raw === 'true' ? true : raw === false || raw === 'false' ? false : undefined;
      if (flag === undefined) errors.push({ code: 'TYPE', input: d.key }); else inputs[d.key] = flag;
      continue;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number') { errors.push({ code: 'TYPE', input: d.key }); continue; }
    const text = String(raw).trim();
    if (d.type === 'date') { if (isDay(text)) inputs[d.key] = text; else errors.push({ code: 'TYPE', input: d.key }); continue; }
    if (d.type === 'datetime') { const at = isoTime(text); if (at) inputs[d.key] = at; else errors.push({ code: 'TYPE', input: d.key }); continue; }
    if (d.type === 'reference' && !ID.test(text)) { errors.push({ code: 'TYPE', input: d.key }); continue; }
    if (d.type === 'text' && text.length > (d.maxLength ?? 4000)) { errors.push({ code: 'TOO_LONG', input: d.key }); continue; }
    if (d.type === 'enum' && !(codes && d.codeGroup && codes(d.codeGroup).includes(text))) { errors.push({ code: 'BAD_ENUM', input: d.key }); continue; }
    inputs[d.key] = text;
  }
  return errors.length ? { ok: false, errors } : { ok: true, inputs };
}

/** A condition (action, transition guard, rule) on the record. Unknown operators and type mismatches fail closed (false). */
export function conditionHolds(node: unknown, values: Readonly<Record<string, unknown>>): boolean {
  if (!isPlain(node)) return false;
  const n = node as any;
  if (n.op === 'all') return Array.isArray(n.args) && n.args.every((a: unknown) => conditionHolds(a, values));
  if (n.op === 'any') return Array.isArray(n.args) && n.args.some((a: unknown) => conditionHolds(a, values));
  if (n.op === 'not') return !conditionHolds(n.arg, values);
  const actual = values[n.field];
  const blank = actual === undefined || actual === null || actual === '';
  if (n.op === 'isEmpty') return blank;
  if (n.op === 'eq') return !blank && actual === n.value;
  if (n.op === 'ne') return blank || actual !== n.value;
  if (n.op === 'in') return !blank && Array.isArray(n.value) && n.value.includes(actual);
  if (n.op === 'gt' || n.op === 'gte' || n.op === 'lt' || n.op === 'lte') return compares(n.op, actual, n.value);
  return false;
}

/** F7: sizes of two numbers, or of two date / datetime texts (ISO, so text order is time order). Anything else is false. */
function compares(op: 'gt' | 'gte' | 'lt' | 'lte', actual: unknown, wanted: unknown): boolean {
  const both = (typeof actual === 'number' && typeof wanted === 'number' && Number.isFinite(actual) && Number.isFinite(wanted))
    || (typeof actual === 'string' && typeof wanted === 'string' && ISO.test(actual) && ISO.test(wanted));
  if (!both) return false;
  const a = actual as number | string, b = wanted as number | string;
  return op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b;
}
const ISO = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

export interface SourceContext { self: Readonly<Record<string, RecordValue>>; selfId: string; steps: ReadonlyMap<string, string | null>; inputs: ActionInputs }
export function sourceValue(src: ActionValueSource, ctx: SourceContext): RecordValue {
  if (src.from === 'self') return ctx.self[src.field] ?? null;
  if (src.from === 'step') return ctx.steps.get(src.step) ?? null;
  if (src.from === 'record') return ctx.selfId;
  if (src.from === 'value') return src.value;
  const v = ctx.inputs[src.input];
  return v === null || v === undefined ? (src.otherwise ? sourceValue(src.otherwise, ctx) : null) : v;
}

/**
 * The values of one step, checked like a write but allowed on fields a screen shows read-only (only actions fill those,
 * e.g. converted_*). System fields and fields the actor may not edit are refused; on create every required field must
 * have a value. Empty values are left out, so an optional field stays empty.
 */
export function stepValues(model: RuntimeModel, objectKey: string, sources: Record<string, ActionValueSource>, ctx: SourceContext,
  mode: 'create' | 'update', access?: FieldAccessOf): { ok: true; values: Record<string, RecordValue> } | { ok: false; errors: RecordError[] } {
  const object = model.object(objectKey);
  if (!object) return { ok: false, errors: [{ code: 'NOT_OBJECT' }] };
  const errors: RecordError[] = [], values: Record<string, RecordValue> = {};
  for (const [name, src] of Object.entries(sources)) {
    const field: FieldDef | undefined = model.field(objectKey, name);
    if (!field) { errors.push({ code: 'UNKNOWN_FIELD', field: name }); continue; }
    if (field.system) { errors.push({ code: 'SYSTEM_FIELD', field: field.key }); continue; }
    const allowed = access?.(field.key);
    if (allowed && !allowed.edit) { errors.push({ code: 'NOT_PERMITTED', field: field.key }); continue; }
    const raw = sourceValue(src, ctx);
    if (raw === null || raw === '') continue;
    const codes = field.enumCodeGroup ? model.codeValues(field.enumCodeGroup).filter(c => c.active).map(c => c.code) : [];
    const checked = checkValue(field, raw, codes);
    if ('error' in checked) errors.push({ code: checked.error, field: field.key }); else values[field.key] = checked.value;
  }
  if (mode === 'create') for (const f of object.object.fields) if (f.required && !f.system && values[f.key] === undefined) errors.push({ code: 'REQUIRED', field: f.key });
  return errors.length ? { ok: false, errors } : { ok: true, values };
}
