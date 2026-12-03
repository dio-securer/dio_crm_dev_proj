// F1-1 metamodel schemas. The admin payload schemas are imported, never copied: an object bundle stores the admin
// SCREEN/FIELD/LIST_VIEW/ACTION/RULE/WORKFLOW payloads as they are, and the global MENU/CODE/TERM/FEATURE payloads too.
// What is new here is only the DATA definition of an object (ObjectDef/FieldDef), deprecation records and overlays.
import { z } from 'zod';
import { payloadSchemas } from '../admin/schemas';
import { configDocumentBaseSchema, overrideOpSchema } from '../admin/versions';
import { orgChartSchema, permissionSetSchema, profileSchema } from './security-schemas';

const P = payloadSchemas;
/** Extension field types of the admin FIELD domain (text, decimal, date, boolean, enum), read from the admin schema. */
const extensionTypeSchema = (P.FIELD.shape.extensionDefinitions as any)._def.innerType.element.shape.type as z.ZodEnum<[string, ...string[]]>;
export const ADMIN_EXTENSION_TYPES = extensionTypeSchema.options as readonly string[];
/**
 * Types added on top of the admin extension types, each with the place that needs it:
 * - integer   : `integer` flag of HqValueRule (hq-standard.ts) and ConfigValueRule (crm-customization.ts); `order` in editor-property-registry.ts.
 * - datetime  : `createdAt: z.string().datetime()` in admin/versions.ts; record timestamps that a date cannot hold.
 * - reference : value type `reference` in HqValueRule (hq-standard.ts) and ConfigValueRule (crm-customization.ts).
 */
export const ADDED_FIELD_TYPES = ['integer', 'datetime', 'reference'] as const;
export const FIELD_TYPES = [...ADMIN_EXTENSION_TYPES, ...ADDED_FIELD_TYPES] as unknown as [string, ...string[]];
export const TEXT_TYPES: readonly string[] = ['text'];
/** A decimal field without precision or scale is DECIMAL(18,4). The checks, the engine and the record tables all read this. */
export const DECIMAL_DEFAULT = { precision: 18, scale: 4 } as const;
export const COMPARABLE_TYPES: readonly string[] = ['integer', 'decimal', 'date', 'datetime'];
/** The locales every label must be translated into, read from the admin TERM schema (no second list). */
export const REQUIRED_LOCALES = (P.TERM.shape.translations.element.shape.locale as z.ZodEnum<[string, ...string[]]>).options as readonly string[];
/** The admin scopes, outermost first (COMMON -> TEMPLATE -> COUNTRY -> COMPANY). */
export const SCOPES = configDocumentBaseSchema.shape.scope.options;

const lowerSnake = z.string().max(100).regex(/^[a-z][a-z0-9_]*$/);
/** F10-1: input formats a text field can demand (checked on save by the engine, shown by the screen). */
export const FIELD_FORMATS = ['email', 'phone', 'url', 'bizno', 'zip', 'user'] as const;
export type FieldFormat = typeof FIELD_FORMATS[number];
/** F10-1: field types that take a min / max range. */
export const RANGE_TYPES: readonly string[] = ['integer', 'decimal'];
const key = z.string().min(1).max(100);
export const deprecationSchema = z.object({ since: z.string().min(1).max(40), replacedBy: key.optional() }).strict();

/**
 * REQ-6: a calculated number field. The value is worked out from other number fields of the same record on every save
 * and stored; nobody writes it. An empty argument makes the result empty; dividing by zero too.
 */
export const FORMULA_OPS = ['add', 'sub', 'mul', 'div'] as const;
export type Formula = { field: string } | { value: number } | { op: typeof FORMULA_OPS[number]; args: Formula[] } | { op: 'round'; arg: Formula; scale: number };
export const formulaSchema: z.ZodType<Formula> = z.lazy(() => z.union([
  z.object({ field: lowerSnake }).strict(),
  z.object({ value: z.number().finite() }).strict(),
  z.object({ op: z.enum(FORMULA_OPS), args: z.array(formulaSchema).min(2).max(10) }).strict(),
  z.object({ op: z.literal('round'), arg: formulaSchema, scale: z.number().int().min(0).max(18) }).strict(),
]));
export const FORMULA_TYPES: readonly string[] = ['integer', 'decimal'];

export const fieldDefSchema = z.object({
  key: lowerSnake.refine(v => !v.startsWith('x_'), 'X_PREFIX_RESERVED'),
  type: z.enum(FIELD_TYPES),
  labelKey: key,
  required: z.boolean().default(false),
  system: z.boolean().default(false),
  maxLength: z.number().int().positive().max(4000).optional(),
  precision: z.number().int().min(1).max(38).optional(),
  scale: z.number().int().min(0).max(18).optional(),
  enumCodeGroup: key.optional(),
  /** F10-2: the enum field above this one; its choices are the children (`parent`) of that field's value. */
  dependsOn: key.optional(),
  referenceObject: lowerSnake.optional(),
  format: z.enum(FIELD_FORMATS).optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  formula: formulaSchema.optional(),
  deprecated: deprecationSchema.optional(),
  aliases: z.array(lowerSnake).default([]),
}).strict();
export type FieldDef = z.infer<typeof fieldDefSchema>;

export const objectDefSchema = z.object({
  key: lowerSnake,
  labelKey: key,
  pluralLabelKey: key,
  fields: z.array(fieldDefSchema),
  deprecated: deprecationSchema.optional(),
  aliases: z.array(lowerSnake).default([]),
  /** F10-5: field groups that mark a likely duplicate (same values in every field of a group); a notice after save, never a refusal. */
  duplicateKeys: z.array(z.array(lowerSnake).min(1).max(3)).max(5).optional(),
  /** F11-2: the text field that names a record (pickers, reference labels). */
  titleField: lowerSnake.optional(),
}).strict();
export type ObjectDef = z.infer<typeof objectDefSchema>;

/**
 * Row access (F2-2): which rows of an object an actor may see. Rules are ORed; an object without rules is closed.
 * `permission`: the rule counts only for an actor who has that permission (closed universe: admin permissionCatalog).
 */
const accessPermission = { permission: key.optional() };
export const rowAccessRuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all'), ...accessPermission }).strict(),
  z.object({ kind: z.literal('none') }).strict(),
  z.object({ kind: z.literal('own'), ownerField: lowerSnake, ...accessPermission }).strict(),
  z.object({ kind: z.literal('members'), ownerField: lowerSnake, ...accessPermission }).strict(),
  z.object({ kind: z.literal('unit'), unitField: lowerSnake, ...accessPermission }).strict(),
  /** F2-7: rows owned by anyone in the subtree of the units the actor heads (metadata/security/org). */
  z.object({ kind: z.literal('subtree'), ownerField: lowerSnake, ...accessPermission }).strict(),
]);
export type RowAccessRule = z.infer<typeof rowAccessRuleSchema>;
export const objectAccessSchema = z.object({ entity: lowerSnake, rules: z.array(rowAccessRuleSchema).min(1) }).strict();
export type ObjectAccess = z.infer<typeof objectAccessSchema>;
/** Field types that can hold a user or unit id, so they can be an ownerField / unitField. */
export const ACCESS_FIELD_TYPES: readonly string[] = ['text', 'reference'];

/** One screen: the admin SCREEN payload and the admin FIELD payload whose sectionIds point into that screen. */
export const screenEntrySchema = z.object({ screen: P.SCREEN, fields: P.FIELD }).strict();
export type ScreenEntry = z.infer<typeof screenEntrySchema>;

/**
 * Engine actions (F3-6, docs/framework/design/F3-conversion.md): the admin ACTION item as it is, plus optional `inputs`
 * (what the user enters) and `steps` (records to create, then a change of the record itself), run in one transaction.
 * The admin ACTION payload is not changed; an action without steps is an admin action as before.
 */
export const actionValueSourceSchema: z.ZodType<ActionValueSource> = z.lazy(() => z.union([
  z.object({ from: z.literal('self'), field: lowerSnake }).strict(),
  z.object({ from: z.literal('record') }).strict(),
  z.object({ from: z.literal('step'), step: lowerSnake }).strict(),
  z.object({ from: z.literal('input'), input: lowerSnake, otherwise: actionValueSourceSchema.optional() }).strict(),
  z.object({ from: z.literal('value'), value: z.union([z.string().max(4000), z.number(), z.boolean()]) }).strict(),
]));
export type ActionValueSource =
  | { from: 'self'; field: string }
  /** The id of the record the action runs on (e.g. an opportunity's source lead). */
  | { from: 'record' }
  | { from: 'step'; step: string }
  | { from: 'input'; input: string; otherwise?: ActionValueSource }
  | { from: 'value'; value: string | number | boolean };
export const actionInputSchema = z.object({
  key: lowerSnake,
  labelKey: key,
  /** F11-1: `date` (YYYY-MM-DD), `datetime` (ISO time) and `boolean` inputs, checked like fields of the same type. */
  type: z.enum(['text', 'reference', 'enum', 'date', 'datetime', 'boolean']),
  referenceObject: lowerSnake.optional(),
  /** F11-1: a reference input whose record must have `field` equal to the value of the other input `input` (e.g. an existing
   * contact of the chosen existing account). The screen lists only such records. */
  within: z.object({ input: lowerSnake, field: lowerSnake }).strict().optional(),
  /** F10-6: the code group of an `enum` input; the value must be one of its active codes. */
  codeGroup: key.optional(),
  required: z.boolean().default(false),
  maxLength: z.number().int().positive().max(4000).optional(),
}).strict();
export const actionStepSchema = z.discriminatedUnion('kind', [
  // `skipIf` (F11-1): the step is skipped when this boolean input is true (e.g. "do not create an opportunity").
  z.object({ kind: z.literal('create'), key: lowerSnake, object: lowerSnake, onlyIfEmpty: lowerSnake.optional(), skipIf: lowerSnake.optional(), values: z.record(lowerSnake, actionValueSourceSchema) }).strict(),
  z.object({ kind: z.literal('update-self'), key: lowerSnake, values: z.record(lowerSnake, actionValueSourceSchema) }).strict(),
]);
export type ActionStep = z.infer<typeof actionStepSchema>;
export type ActionInput = z.infer<typeof actionInputSchema>;
const adminActions = P.ACTION.shape.actions.element;
export const engineActionSchema = adminActions.extend({
  inputs: z.array(actionInputSchema).max(20).optional(),
  steps: z.array(actionStepSchema).min(1).max(10).optional(),
}).strict();
export const objectActionsSchema = P.ACTION.extend({ actions: z.array(engineActionSchema) }).strict();
export type EngineAction = z.infer<typeof engineActionSchema>;

/**
 * Approval (F5-1, docs/framework/design/F5-approval.md): the admin APPROVAL payload widened by `.extend` with three things only:
 * the object it belongs to (`entity`), the transition actions a policy is attached to (`actionKeys`), and the approver type
 * ORG_HEAD (the head of the requester's unit in the approved org chart). The admin APPROVAL payload itself is not changed.
 */
const adminPolicy = P.APPROVAL.shape.policies.element, adminRoute = P.APPROVAL.shape.routes.element;
const adminStep = adminRoute.shape.steps.element, adminApprover = adminStep.shape.approvers.element;
export const APPROVER_TYPES = [...adminApprover.shape.type.options, 'ORG_HEAD'] as const;
/** What F5 runs (anything else is B03): one approver of type ORG_HEAD per SEQUENTIAL step, no due days, no alternate. */
export const APPROVAL_SUPPORTED = { mode: 'SEQUENTIAL', approverType: 'ORG_HEAD', dueBusinessDays: 0 } as const;
/** `requester`: the head of the requester's unit. `next`: the head of the unit above the previous step's approver's unit. */
export const APPROVER_KEYS = ['requester', 'next'] as const;
export type ApproverKey = typeof APPROVER_KEYS[number];
export const approvalApproverSchema = adminApprover.extend({ type: z.enum(APPROVER_TYPES) }).strict();
export const approvalStepSchema = adminStep.extend({ approvers: z.array(approvalApproverSchema).min(1) }).strict();
export const approvalRouteSchema = adminRoute.extend({ steps: z.array(approvalStepSchema).min(1) }).strict();
export const approvalPolicySchema = adminPolicy.extend({ actionKeys: z.array(key).min(1).max(50) }).strict();
export const objectApprovalSchema = P.APPROVAL.extend({ entity: lowerSnake, policies: z.array(approvalPolicySchema), routes: z.array(approvalRouteSchema) }).strict();
export type ObjectApproval = z.infer<typeof objectApprovalSchema>;
export type ApprovalPolicy = z.infer<typeof approvalPolicySchema>;
export type ApprovalRoute = z.infer<typeof approvalRouteSchema>;

/**
 * In-app notifications (F5-1): metadata/notifications.json is the admin NOTIFICATION payload as it is. These are the events
 * the engine raises and the one recipient each may name (N01, N02). Texts are TERM keys (`templateKey`), so `templates` stays empty.
 */
export const NOTIFICATION_EVENTS = {
  APPROVAL_REQUESTED: 'APPROVER',
  APPROVAL_APPROVED: 'REQUESTER',
  APPROVAL_REJECTED: 'REQUESTER',
  APPROVAL_CANCELLED: 'APPROVER',
  RECORD_STATE_CHANGED: 'RECORD_OWNER',
} as const;
export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;
export type NotificationRecipient = typeof NOTIFICATION_EVENTS[NotificationEvent];
/** The only channel F5 sends on (EMAIL is N03). */
export const NOTIFICATION_CHANNEL = 'IN_APP';

export const objectBundleSchema = z.object({
  object: objectDefSchema,
  screens: z.array(screenEntrySchema).default([]),
  listViews: P.LIST_VIEW.optional(),
  actions: objectActionsSchema.optional(),
  rules: P.RULE.optional(),
  workflow: P.WORKFLOW.optional(),
  access: objectAccessSchema.optional(),
  approval: objectApprovalSchema.optional(),
}).strict();
export type ObjectBundle = z.infer<typeof objectBundleSchema>;

/** Admin LIST_VIEW, ACTION and MENU items have no deprecation field, so their deprecation is recorded here. */
export const deprecationRecordSchema = z.object({
  kind: z.enum(['LIST_VIEW', 'ACTION', 'MENU']),
  entity: lowerSnake.optional(),
  key,
  since: z.string().min(1).max(40),
  replacedBy: key.optional(),
}).strict();
export type DeprecationRecord = z.infer<typeof deprecationRecordSchema>;

export const OVERLAY_DOMAINS = ['MENU', 'CODE', 'TERM', 'FEATURE', 'SCREEN', 'FIELD', 'LIST_VIEW', 'ACTION', 'RULE', 'WORKFLOW'] as const;
export const ENTITY_DOMAINS: readonly string[] = ['SCREEN', 'FIELD', 'LIST_VIEW', 'ACTION', 'RULE', 'WORKFLOW'];
export const SCREEN_DOMAINS: readonly string[] = ['SCREEN', 'FIELD'];
/**
 * An overlay changes one payload for one scope with the admin override operations (SET, REMOVE_ITEM, RESET).
 * "Remove this menu for this company" is `{ op: 'REMOVE_ITEM', path: [{ property: 'nodes' }, { itemKey: '<menu id>' }] }`.
 * Object data definitions (ObjectDef) cannot be overlaid: a company hides a field, it does not delete the data field.
 */
export const overlaySchema = z.object({
  scope: configDocumentBaseSchema.shape.scope,
  scopeKey: z.string().min(1).max(100),
  domain: z.enum(OVERLAY_DOMAINS),
  entity: lowerSnake.optional(),
  screenKey: key.optional(),
  overrides: z.array(overrideOpSchema).min(1),
}).strict();
export type Overlay = z.infer<typeof overlaySchema>;

export const METADATA_SCHEMA_VERSION = 1;
export const metadataBundleSchema = z.object({
  schemaVersion: z.literal(METADATA_SCHEMA_VERSION),
  objects: z.array(objectBundleSchema),
  menu: P.MENU.optional(),
  codes: P.CODE.optional(),
  terms: P.TERM.optional(),
  features: P.FEATURE.optional(),
  notifications: P.NOTIFICATION.optional(),
  deprecations: z.array(deprecationRecordSchema).default([]),
  overlays: z.array(overlaySchema).default([]),
  permissionSets: z.array(permissionSetSchema).default([]),
  /** Absent: no profiles file, nothing narrowed (as before F2-7). Present, even empty: a declaration, closed by default. */
  profiles: z.array(profileSchema).optional(),
  orgCharts: z.array(orgChartSchema).default([]),
}).strict();
export type MetadataBundle = z.infer<typeof metadataBundleSchema>;
export type MetadataBundleInput = z.input<typeof metadataBundleSchema>;
