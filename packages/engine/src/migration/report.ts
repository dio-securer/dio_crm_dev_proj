// The migration report (F9-2, design §6): counts by outcome, refusals and notes by reason, and some rows as examples.
// Only the old key and the hospital (record) name are shown; phone, e-mail and the other values never go in the report.
import type { MigrationMap, MigrationNoteCode } from './map';
import type { ImportError, RowOutcome } from './rows';

export interface RowResult { sourceId: string; name?: string; outcome: RowOutcome; errors?: ImportError[]; notes?: MigrationNoteCode[] }
export interface MigrationReport {
  object: string;
  sourceTable: string;
  company: number;
  apply: boolean;
  runId: string;
  rows: number;
  counts: Record<RowOutcome, number>;
  /** `CODE field` -> rows refused for it. */
  refusals: Record<string, number>;
  notes: Record<string, number>;
  left: MigrationMap['left'];
  /** Up to `examples` rows of each outcome other than SAME and NEW. */
  examples: RowResult[];
}

const OUTCOMES: RowOutcome[] = ['NEW', 'UPDATE', 'SAME', 'CONFLICT_EDITED', 'CONFLICT_MISSING', 'DELETED', 'REFUSED'];
const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };

export function migrationReport(map: MigrationMap, run: { company: number; apply: boolean; runId: string }, results: readonly RowResult[], examples = 20): MigrationReport {
  const counts = Object.fromEntries(OUTCOMES.map(o => [o, 0])) as Record<RowOutcome, number>;
  const refusals: Record<string, number> = {}, notes: Record<string, number> = {}, shown: Record<string, number> = {};
  const out: RowResult[] = [];
  for (const r of results) {
    counts[r.outcome] += 1;
    for (const e of r.errors ?? []) bump(refusals, `${e.code} ${e.field}`);
    for (const n of r.notes ?? []) bump(notes, n);
    if (r.outcome === 'SAME' || r.outcome === 'NEW') continue;
    if ((shown[r.outcome] ?? 0) < examples) { bump(shown, r.outcome); out.push(r); }
  }
  return { object: map.object, sourceTable: map.sourceTable, ...run, rows: results.length, counts, refusals, notes, left: map.left, examples: out };
}

/** True when every row was moved or already the same (nothing refused, no conflict). DELETED rows are skipped by design. */
export const migrationClean = (r: MigrationReport) => r.counts.REFUSED + r.counts.CONFLICT_EDITED + r.counts.CONFLICT_MISSING === 0;
