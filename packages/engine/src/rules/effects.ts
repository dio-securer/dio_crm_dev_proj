// Admin rules (F7, docs/framework/design/F7-rules.md): an object's rules.json as tightening effects on a record's values.
// Pure: which rules hold, what they hide, require, lock or turn off, and which writes they refuse. The screen has its own
// small copy of this calculation (packages/engine-ui/src/rules.ts); both run test/rule-cases.json so they never differ.
import type { ObjectBundle } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import { conditionHolds } from '../records/actions';
import type { RecordError } from '../records/types';

export type RuleDef = NonNullable<ObjectBundle['rules']>['rules'][number];
export type RuleTrigger = RuleDef['trigger'];
export type RuleEffectKind = 'hidden' | 'required' | 'readOnly' | 'actionOff';

/** What the rules that hold do, each target with the ids of the rules that do it (in rules.json order). */
export interface RuleEffects { hidden: Record<string, string[]>; required: Record<string, string[]>; readOnly: Record<string, string[]>; actionOff: Record<string, string[]> }
/** One refused write: the rule, its message key, the field and what the rule asked of it. */
export interface RuleRefusal { rule: string; messageKey: string; field: string; effect: 'required' | 'readOnly' }

const blank = (v: unknown) => v === undefined || v === null || v === '';
const push = (into: Record<string, string[]>, key: string, id: string) => { (into[key] ??= []).includes(id) || into[key].push(id); };

export function rulesOf(model: RuntimeModel, objectKey: string): RuleDef[] {
  return model.object(objectKey)?.rules?.rules ?? [];
}

/** The effects of the rules of these triggers whose condition holds on `values`. Only tightening effects count (E01 refuses the rest). */
export function ruleEffects(rules: readonly RuleDef[], triggers: readonly RuleTrigger[], values: Readonly<Record<string, unknown>>): RuleEffects {
  const out: RuleEffects = { hidden: {}, required: {}, readOnly: {}, actionOff: {} };
  for (const r of rules) {
    if (!triggers.includes(r.trigger) || !conditionHolds(r.condition, values)) continue;
    for (const e of r.effects) {
      if (e.visible === false) push(out.hidden, e.target, r.id);
      if (e.required === true) push(out.required, e.target, r.id);
      if (e.readOnly === true) push(out.readOnly, e.target, r.id);
      if (e.actionEnabled === false) push(out.actionOff, e.target, r.id);
    }
  }
  return out;
}

const keyOf = (rules: readonly RuleDef[], id: string) => rules.find(r => r.id === id)?.errorKey ?? '';

/**
 * The writes the rules refuse (DISPLAY and SAVE rules). Read-only is judged on the values before the write (on create: the
 * values sent), so a locked field cannot be changed in the same save that changes the condition; required is judged on the
 * values after the write. `changed` are the fields this write gives a new value.
 */
export function ruleWriteRefusals(rules: readonly RuleDef[], before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>,
  changed: readonly string[]): RuleRefusal[] {
  const out: RuleRefusal[] = [];
  const locked = ruleEffects(rules, ['DISPLAY', 'SAVE'], before).readOnly;
  for (const field of changed) for (const rule of locked[field] ?? []) out.push({ rule, messageKey: keyOf(rules, rule), field, effect: 'readOnly' });
  const required = ruleEffects(rules, ['DISPLAY', 'SAVE'], after).required;
  for (const [field, ids] of Object.entries(required)) if (blank(after[field])) for (const rule of ids) out.push({ rule, messageKey: keyOf(rules, rule), field, effect: 'required' });
  return out;
}

/** The ACTION rules that turn this action off on a record with these values ([] when it may run). */
export function actionOffBy(rules: readonly RuleDef[], actionKey: string, values: Readonly<Record<string, unknown>>): { rule: string; messageKey: string }[] {
  return (ruleEffects(rules, ['ACTION'], values).actionOff[actionKey] ?? []).map(rule => ({ rule, messageKey: keyOf(rules, rule) }));
}

/** Refusals as the API's record errors (400 RULE_REFUSED). */
export const ruleErrors = (refusals: readonly RuleRefusal[]): RecordError[] =>
  refusals.map(r => ({ code: r.effect === 'required' ? 'RULE_REQUIRED' : 'RULE_READ_ONLY', field: r.field, rule: r.rule }));
