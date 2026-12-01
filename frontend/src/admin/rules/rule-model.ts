// The rule editor's draft (F7-4, docs/framework/design/F7-rules.md §5). Pure: turns the published rules into editable
// rules ("all" or "any" of comparison rows, effects as target + kind, a message in both languages) and back into
// rules.json. A condition deeper than that stays as it is and the editor does not change it (only removing the rule).
// The server checks everything again (tighten only, names, messages).
export type Locale = 'ko-KR' | 'en-US';
export const LOCALES: readonly Locale[] = ['ko-KR', 'en-US'];
export type Trigger = 'DISPLAY' | 'SAVE' | 'ACTION';
export type Op = 'eq' | 'ne' | 'in' | 'isEmpty' | 'notEmpty' | 'gt' | 'gte' | 'lt' | 'lte';
export const OPS: readonly Op[] = ['eq', 'ne', 'in', 'isEmpty', 'notEmpty', 'gt', 'gte', 'lt', 'lte'];
export const SIZE_OPS: readonly Op[] = ['gt', 'gte', 'lt', 'lte'];
export type EffectKind = 'hidden' | 'required' | 'readOnly' | 'actionOff';
export const FIELD_EFFECTS: readonly EffectKind[] = ['hidden', 'required', 'readOnly'];

export interface EditorField { key: string; label: string; type: string; required: boolean; system?: boolean; options?: { code: string; label: string }[] }
export interface Row { field: string; op: Op; value: string }
export interface RuleDraft {
  id: string; trigger: Trigger; mode: 'all' | 'any'; rows: Row[]; effects: { target: string; effect: EffectKind }[];
  messageKey: string; messages: Record<Locale, string>;
  /** A published condition the editor cannot show as rows: kept as it is. */
  fixed?: unknown;
}
/** rules.json's rule (admin contract RULE). */
export interface RuleFile { id: string; trigger: Trigger; condition: unknown; effects: Record<string, unknown>[]; errorKey: string }

export const NEW_RULE_ID = /^[a-z][a-z0-9_]{0,40}$/;
export const messageKeyOf = (object: string, id: string) => `${object}.rule.${id}`;
const SIZE_TYPES = ['integer', 'decimal', 'date', 'datetime'];
export const opsFor = (field: EditorField | undefined): Op[] => OPS.filter(op => !SIZE_OPS.includes(op) || SIZE_TYPES.includes(field?.type ?? ''));
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === undefined || v === null ? '' : String(v));

function rowOf(node: unknown): Row | undefined {
  if (!plain(node)) return undefined;
  if (node.op === 'not' && plain(node.arg) && node.arg.op === 'isEmpty' && typeof node.arg.field === 'string') return { field: node.arg.field, op: 'notEmpty', value: '' };
  if (typeof node.field !== 'string' || !OPS.includes(node.op as Op) || node.op === 'notEmpty') return undefined;
  return { field: node.field, op: node.op as Op, value: text(node.value) };
}

export function draftOf(r: RuleFile, messages: Record<string, Record<string, string>>): RuleDraft {
  const one = rowOf(r.condition), c = r.condition as { op?: unknown; args?: unknown };
  const many = !one && (c?.op === 'all' || c?.op === 'any') && Array.isArray(c.args) ? c.args.map(rowOf) : undefined;
  const rows = one ? [one] : many && many.every(Boolean) && many.length ? (many as Row[]) : undefined;
  const effects = r.effects.flatMap(e => {
    const target = String(e.target);
    return [e.visible === false && 'hidden', e.required === true && 'required', e.readOnly === true && 'readOnly', e.actionEnabled === false && 'actionOff']
      .filter((k): k is EffectKind => !!k).map(effect => ({ target, effect }));
  });
  return { id: r.id, trigger: r.trigger, mode: c?.op === 'any' ? 'any' : 'all', rows: rows ?? [], effects, messageKey: r.errorKey,
    messages: { 'ko-KR': messages[r.errorKey]?.['ko-KR'] ?? '', 'en-US': messages[r.errorKey]?.['en-US'] ?? '' }, ...(rows ? {} : { fixed: r.condition }) };
}

/** A typed value of a row for the field: numbers for number fields, true/false for yes-no, a list for `in`. */
export function valueOf(field: EditorField | undefined, row: Row): unknown {
  const one = (s: string): string | number | boolean => {
    const t = s.trim();
    if (field?.type === 'integer' || field?.type === 'decimal') { const n = Number(t); return t !== '' && Number.isFinite(n) ? n : t; }
    if (field?.type === 'boolean') return t === 'true';
    return t;
  };
  return row.op === 'in' ? row.value.split(',').map(one).filter(v => v !== '') : one(row.value);
}

export function conditionOf(d: RuleDraft, fields: readonly EditorField[]): unknown {
  if (d.fixed !== undefined) return d.fixed;
  const node = (r: Row) => {
    if (r.op === 'notEmpty') return { op: 'not', arg: { op: 'isEmpty', field: r.field } };
    if (r.op === 'isEmpty') return { op: 'isEmpty', field: r.field };
    return { op: r.op, field: r.field, value: valueOf(fields.find(f => f.key === r.field), r) };
  };
  return d.rows.length === 1 ? node(d.rows[0]) : { op: d.mode, args: d.rows.map(node) };
}

const EFFECT_PROP: Record<EffectKind, Record<string, boolean>> = { hidden: { visible: false }, required: { required: true }, readOnly: { readOnly: true }, actionOff: { actionEnabled: false } };
export function fileRuleOf(d: RuleDraft, fields: readonly EditorField[]): RuleFile {
  return { id: d.id, trigger: d.trigger, condition: conditionOf(d, fields), effects: d.effects.map(e => ({ target: e.target, ...EFFECT_PROP[e.effect] })), errorKey: d.messageKey };
}

/** The body of a stage: rules.json's rules and the messages of the editor's own keys (`<object>.rule.<id>`). */
export function stageBody(object: string, drafts: readonly RuleDraft[], fields: readonly EditorField[]) {
  const own = `${object}.rule.`;
  const messages: Record<string, Record<Locale, string>> = {};
  for (const d of drafts) if (d.messageKey.startsWith(own)) messages[d.messageKey] = { 'ko-KR': d.messages['ko-KR'].trim(), 'en-US': d.messages['en-US'].trim() };
  return { rules: drafts.map(d => fileRuleOf(d, fields)), messages };
}

/** What blocks staging, before the server sees it (the server checks again): keys of i18n texts with the rule id. */
export function draftProblems(drafts: readonly RuleDraft[]): { id: string; problem: string }[] {
  const out: { id: string; problem: string }[] = [];
  const seen = new Set<string>();
  for (const d of drafts) {
    if (!NEW_RULE_ID.test(d.id)) out.push({ id: d.id, problem: 'badId' });
    if (seen.has(d.id)) out.push({ id: d.id, problem: 'duplicateId' });
    seen.add(d.id);
    if (d.fixed === undefined && (!d.rows.length || d.rows.some(r => !r.field || (!['isEmpty', 'notEmpty'].includes(r.op) && r.value.trim() === '')))) out.push({ id: d.id, problem: 'condition' });
    if (!d.effects.length || d.effects.some(e => !e.target)) out.push({ id: d.id, problem: 'effects' });
    if (d.effects.some(e => (e.effect === 'actionOff') !== (d.trigger === 'ACTION'))) out.push({ id: d.id, problem: 'effectTrigger' });
    if (LOCALES.some(l => !d.messages[l].trim())) out.push({ id: d.id, problem: 'message' });
  }
  return out;
}

export function newRule(object: string, taken: readonly string[]): RuleDraft {
  let n = taken.length + 1;
  while (taken.includes(`rule_${n}`)) n += 1;
  const id = `rule_${n}`;
  return { id, trigger: 'DISPLAY', mode: 'all', rows: [{ field: '', op: 'eq', value: '' }], effects: [{ target: '', effect: 'readOnly' }], messageKey: messageKeyOf(object, id), messages: { 'ko-KR': '', 'en-US': '' } };
}

/** Renaming a new rule moves its own message key with it. */
export function renamed(object: string, d: RuleDraft, id: string): RuleDraft {
  return { ...d, id, messageKey: d.messageKey === messageKeyOf(object, d.id) ? messageKeyOf(object, id) : d.messageKey };
}

/** The drafts as screen rules (engine-ui's shape), for trying them on typed values. */
export function screenRulesOf(drafts: readonly RuleDraft[], fields: readonly EditorField[], locale: Locale) {
  return drafts.map(d => ({ id: d.id, trigger: d.trigger, condition: conditionOf(d, fields), effects: d.effects, message: d.messages[locale] }));
}
