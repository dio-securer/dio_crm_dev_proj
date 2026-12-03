// Calculated number fields (REQ-6): the value of each `formula` field, worked out from the record's other values.
// Pure. The store calls it on every insert and update, so every write path (API, action steps, migration) stores the same result.
import type { FieldDef, Formula } from '@dio-crm/contracts/metadata';
import type { RecordValue } from './types';

const num = (v: RecordValue | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The value of one formula over `values`; null when an argument is empty, or on a division by zero. */
export function evaluateFormula(f: Formula, values: Record<string, RecordValue>): number | null {
  if ('field' in f) return num(values[f.field]);
  if ('value' in f) return f.value;
  if (f.op === 'round') {
    const v = evaluateFormula(f.arg, values);
    if (v === null) return null;
    const k = 10 ** f.scale;
    return Math.round(v * k) / k;
  }
  const args = f.args.map(a => evaluateFormula(a, values));
  if (args.some(a => a === null)) return null;
  const [first, ...rest] = args as number[];
  switch (f.op) {
    case 'add': return rest.reduce((a, b) => a + b, first);
    case 'sub': return rest.reduce((a, b) => a - b, first);
    case 'mul': return rest.reduce((a, b) => a * b, first);
    case 'div': return rest.some(b => b === 0) ? null : rest.reduce((a, b) => a / b, first);
  }
}

/** Fits a result into its field: integers are rounded, decimals keep the field's scale. */
function fit(field: FieldDef, v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  const scale = field.type === 'integer' ? 0 : field.scale ?? 4;
  const k = 10 ** scale;
  return Math.round(v * k) / k;
}

/**
 * The formula fields of `fields`, computed over `values` (the whole record after the write). Formulas may read other
 * formula fields (the checks refuse loops), so they are worked out until nothing changes.
 */
export function formulaValues(fields: readonly FieldDef[], values: Record<string, RecordValue>): Record<string, RecordValue> {
  const calc = fields.filter(f => f.formula && !f.deprecated);
  if (!calc.length) return {};
  const all: Record<string, RecordValue> = { ...values };
  for (let round = 0; round <= calc.length; round++) {
    let changed = false;
    for (const f of calc) {
      const v = fit(f, evaluateFormula(f.formula!, all));
      if (all[f.key] !== v) { all[f.key] = v; changed = true; }
    }
    if (!changed) break;
  }
  return Object.fromEntries(calc.map(f => [f.key, all[f.key] ?? null]));
}

/** Formula fields are never written by anyone: the API answers READ_ONLY_FIELD for them. */
export const formulaFieldKeys = (fields: readonly FieldDef[]): string[] => fields.filter(f => f.formula).map(f => f.key);
