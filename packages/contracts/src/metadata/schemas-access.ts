// Row access rules (F2-2, F2-7; F15-3 `readOnly` and `where`), apart from schemas.ts so that file stays under the size
// rule (G03). Rules are ORed; an object without rules is closed.
import { z } from 'zod';

const lowerSnake = z.string().max(100).regex(/^[a-z][a-z0-9_]*$/);
const key = z.string().min(1).max(100);

/**
 * `permission`: the rule counts only for an actor who has that permission (closed universe: admin permissionCatalog).
 * `readOnly` (F15-3): rows seen only through such rules are read (and commented on), never written: no edit, delete,
 * action, file upload or lines save. Absent: the rule lets the actor write what it shows, as before.
 */
const common = { permission: key.optional(), readOnly: z.literal(true).optional() };
/** F15-3: `all` narrowed to the rows whose enum field holds one of these codes. */
export const accessWhereSchema = z.object({ field: lowerSnake, values: z.array(z.string().min(1).max(100)).min(1).max(50) }).strict();
export type AccessWhere = z.infer<typeof accessWhereSchema>;

export const rowAccessRuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all'), where: accessWhereSchema.optional(), ...common }).strict(),
  z.object({ kind: z.literal('none') }).strict(),
  z.object({ kind: z.literal('own'), ownerField: lowerSnake, ...common }).strict(),
  z.object({ kind: z.literal('members'), ownerField: lowerSnake, ...common }).strict(),
  z.object({ kind: z.literal('unit'), unitField: lowerSnake, ...common }).strict(),
  /** F2-7: rows owned by anyone in the subtree of the units the actor heads (metadata/security/org). */
  z.object({ kind: z.literal('subtree'), ownerField: lowerSnake, ...common }).strict(),
]);
export type RowAccessRule = z.infer<typeof rowAccessRuleSchema>;
export const objectAccessSchema = z.object({ entity: lowerSnake, rules: z.array(rowAccessRuleSchema).min(1) }).strict();
export type ObjectAccess = z.infer<typeof objectAccessSchema>;

/** F15-2: comments on each record: many people add, nobody overwrites; the writer hides their own. Absent: off. */
export const commentsSchema = z.object({ enabled: z.boolean() }).strict();

/**
 * F14-3 record files; F15-4 adds:
 * `mode: "latest"`: a new upload (of the same kind) makes the earlier live ones "previous versions"; nothing is deleted.
 * `kinds`: a code group; each upload names one of its codes (contract: SIGNED_CONTRACT, OTHER).
 * `shareOffWhen`: no "share" button (phones) on records whose enum field holds one of these codes (price lists).
 */
export const filesSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['all', 'latest']).optional(),
  kinds: key.optional(),
  shareOffWhen: accessWhereSchema.optional(),
}).strict();
export type FilesSetting = z.infer<typeof filesSchema>;
