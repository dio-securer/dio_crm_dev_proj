// F16-3, F16-4: the shapes of totals over child records (field `rollup`) and of child rows edited as one table (object
// `lines`), apart from schemas.ts so that file stays under the size rule (G03).
import { z } from 'zod';

const lowerSnake = z.string().max(100).regex(/^[a-z][a-z0-9_]*$/);

/** F16-3: a total over the child rows that point at this record through `via` (sum of a number field, or a count). */
export const ROLLUP_OPS = ['sum', 'count'] as const;
export const rollupSchema = z.object({ object: lowerSnake, via: lowerSnake, op: z.enum(ROLLUP_OPS), field: lowerSnake.optional() }).strict();
export type Rollup = z.infer<typeof rollupSchema>;

/**
 * F16-4: one table of child rows (`object`, pointing here through `via`). `columns`: the child fields shown and edited;
 * `numberField`: an integer field the engine numbers 1, 2, … in row order; `split`: the child number field that a
 * "divide" tool fills so the rows add up to this object's number field `of`.
 */
export const linesSchema = z.object({
  object: lowerSnake, via: lowerSnake, columns: z.array(lowerSnake).min(1).max(12), numberField: lowerSnake.optional(),
  split: z.object({ amount: lowerSnake, of: lowerSnake }).strict().optional(),
  /** F17-2: fields of this object copied onto every saved row (same key and type on the child, e.g. a target's period). */
  copy: z.array(lowerSnake).min(1).max(5).optional(),
}).strict();
export type LinesDef = z.infer<typeof linesSchema>;
