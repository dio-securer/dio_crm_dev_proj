// Admin rules on the screen (F7-3, docs/framework/design/F7-rules.md §4): the same calculation as the engine's
// (packages/engine/src/rules/effects.ts, conditionHolds in records/actions.ts), small and without the engine, because the
// engine's build cannot run in the browser. Both run packages/engine/test/rule-cases.json, so they never decide differently.
// The screen only shows; the server refuses again whatever the screen sent.
import type { UiRule, UiRuleEffect } from '@dio-crm/engine';
import type { EngineUiModel, FieldValue } from './types';

export type ScreenRuleEffects = Record<UiRuleEffect, Record<string, string[]>>;
type Trigger = UiRule['trigger'];

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const ISO = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

function compares(op: string, actual: unknown, wanted: unknown): boolean {
  const both = (typeof actual === 'number' && typeof wanted === 'number' && Number.isFinite(actual) && Number.isFinite(wanted))
    || (typeof actual === 'string' && typeof wanted === 'string' && ISO.test(actual) && ISO.test(wanted));
  if (!both) return false;
  const a = actual as number | string, b = wanted as number | string;
  return op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b;
}

/** A condition on the values. Unknown operators and type mismatches are false (closed), as in the engine. */
export function conditionHolds(node: unknown, values: Readonly<Record<string, unknown>>): boolean {
  if (!isPlain(node)) return false;
  const n = node as { op?: unknown; args?: unknown; arg?: unknown; field?: unknown; value?: unknown };
  if (n.op === 'all') return Array.isArray(n.args) && n.args.every(a => conditionHolds(a, values));
  if (n.op === 'any') return Array.isArray(n.args) && n.args.some(a => conditionHolds(a, values));
  if (n.op === 'not') return !conditionHolds(n.arg, values);
  const actual = values[String(n.field)];
  const blank = actual === undefined || actual === null || actual === '';
  if (n.op === 'isEmpty') return blank;
  if (n.op === 'eq') return !blank && actual === n.value;
  if (n.op === 'ne') return blank || actual !== n.value;
  if (n.op === 'in') return !blank && Array.isArray(n.value) && n.value.includes(actual);
  if (n.op === 'gt' || n.op === 'gte' || n.op === 'lt' || n.op === 'lte') return compares(n.op, actual, n.value);
  return false;
}

/** The effects of the rules of these triggers that hold on `values`: each target with the ids of its rules, in order. */
export function ruleEffects(rules: readonly UiRule[], triggers: readonly Trigger[], values: Readonly<Record<string, unknown>>): ScreenRuleEffects {
  const out: ScreenRuleEffects = { hidden: {}, required: {}, readOnly: {}, actionOff: {} };
  for (const r of rules) {
    if (!triggers.includes(r.trigger) || !conditionHolds(r.condition, values)) continue;
    for (const e of r.effects) { const list = (out[e.effect][e.target] ??= []); if (!list.includes(r.id)) list.push(r.id); }
  }
  return out;
}

/** The messages of these rules, once each, in the model's language. */
export function ruleMessages(model: EngineUiModel, ids: readonly string[] | undefined): string[] {
  return [...new Set(ids ?? [])].map(id => model.rules?.find(r => r.id === id)?.message ?? id);
}

/**
 * What the form shows now (DISPLAY rules): hidden and required on the values as they are being typed; read-only on the
 * values before the change (the loaded record; on create the values typed), as the server judges it.
 */
export function formRuleEffects(model: EngineUiModel, current: Readonly<Record<string, FieldValue>>, before: Readonly<Record<string, FieldValue>> | undefined): ScreenRuleEffects {
  const rules = model.rules ?? [];
  const now = ruleEffects(rules, ['DISPLAY'], current);
  return { ...now, readOnly: ruleEffects(rules, ['DISPLAY'], before ?? current).readOnly };
}
