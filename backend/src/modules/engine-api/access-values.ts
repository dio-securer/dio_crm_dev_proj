// Owner and unit values are stored trimmed (F3-4 review). SQL Server ignores trailing spaces when it compares, the
// engine does not; a stored "u1 " would be counted by the SQL condition but dropped by the engine's own row check.
import type { RowAccessRule } from '@dio-crm/engine';

export function trimAccessValues<V extends Record<string, unknown>>(rules: readonly RowAccessRule[], values: V): V {
  const keys = new Set(rules.flatMap(r => ('ownerField' in r ? [r.ownerField] : 'unitField' in r ? [r.unitField] : [])));
  const out: Record<string, unknown> = { ...values };
  for (const k of keys) if (typeof out[k] === 'string') out[k] = (out[k] as string).trim();
  return out as V;
}
