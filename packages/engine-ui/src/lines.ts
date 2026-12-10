// F16-4: the arithmetic of the lines editor, pure so it can be tested without a screen.

/** `total` divided over `count` rows in whole units; what is left over goes to the last row. */
export function splitAmounts(total: number, count: number): number[] {
  if (!Number.isFinite(total) || !Number.isInteger(count) || count < 1) return [];
  const each = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? total - each * (count - 1) : each));
}

/** The sum of the numbers among `values` (text that is not a number counts as 0). */
export function sumOf(values: readonly (string | boolean)[]): number {
  return values.reduce<number>((n, v) => { const x = Number(v); return typeof v === 'string' && v.trim() !== '' && Number.isFinite(x) ? n + x : n; }, 0);
}

/**
 * The divide tool: `count` rows (stored rows kept first, blank ones added) whose `amount` cells add up to `target`, and
 * the stored rows it leaves out (to delete on save). Undefined when the count is not a whole number from 1 to `max`.
 */
export function dividedRows<R extends { id?: string; values: Record<string, string | boolean> }>(rows: readonly R[], count: number, target: number, amount: string, blank: () => R, max: number): { rows: R[]; dropped: R[] } | undefined {
  if (!Number.isInteger(count) || count < 1 || count > max) return undefined;
  const parts = splitAmounts(target, count);
  const kept = Array.from({ length: count }, (_, i) => rows[i] ?? blank());
  return { rows: kept.map((r, i) => ({ ...r, values: { ...r.values, [amount]: String(parts[i]) } })), dropped: rows.slice(count) };
}
