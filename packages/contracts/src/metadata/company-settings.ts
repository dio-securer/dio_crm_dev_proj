// F17-1: values a company may set differently (metadata/settings.json), beside the on/off switches of features.json.
// A setting has one value for every company and may name other values for some companies (by company code, as F13-1:
// never by database number). The known settings and the values they take are closed here; code reads a value with
// settingFor and never branches on a company itself (G06).
import { z } from 'zod';
import { companyCodesSchema } from './company-scope';

export const settingValueSchema = z.union([z.string().max(100), z.number(), z.boolean(), z.array(z.string().max(100)).max(50)]);
export type SettingValue = z.infer<typeof settingValueSchema>;
export const engineSettingSchema = z.object({
  key: z.string().min(1).max(100),
  value: settingValueSchema,
  /** Other values for some companies; the first entry that names the company wins. */
  companies: z.array(z.object({ companyCodes: companyCodesSchema.min(1), value: settingValueSchema }).strict()).max(50).optional(),
}).strict();
export type EngineSetting = z.infer<typeof engineSettingSchema>;
export const engineSettingsSchema = z.object({ items: z.array(engineSettingSchema) }).strict();
export type EngineSettings = z.infer<typeof engineSettingsSchema>;

/** What each known setting holds. `codes` values must be codes of the named group; `oneOf` values one of the list. */
export type SettingKind =
  | { type: 'oneOf'; values: readonly string[] }
  | { type: 'integer'; min: number; max: number }
  | { type: 'boolean' }
  | { type: 'codes'; codeGroup: string };

/** Where the achieved amount of a sales target comes from (F17-3). */
export const TARGET_ACTUAL_BASES = ['erp_sales', 'order_amount', 'contract_amount'] as const;
export type TargetActualBasis = (typeof TARGET_ACTUAL_BASES)[number];

export const SETTING_KINDS: Readonly<Record<string, SettingKind>> = {
  /** F17-3: ERP sales copy (a company with the ERP link), or the engine order or contract amount. */
  target_actual_basis: { type: 'oneOf', values: TARGET_ACTUAL_BASES },
  /** F17-4: an account not visited for more than this many days is listed as not visited. */
  visit_idle_days: { type: 'integer', min: 1, max: 3650 },
  /** F17-4: the activity types that count as a visit. */
  visit_activity_types: { type: 'codes', codeGroup: 'activity_type' },
  /** F17-4: a visit counts only once its OUT time is set. */
  visit_requires_out: { type: 'boolean' },
};

/** Does `value` fit `kind`? Code values are checked against the bundle's codes by the validator, not here. */
export function settingValueFits(kind: SettingKind, value: SettingValue): boolean {
  switch (kind.type) {
    case 'oneOf': return typeof value === 'string' && kind.values.includes(value);
    case 'integer': return typeof value === 'number' && Number.isInteger(value) && value >= kind.min && value <= kind.max;
    case 'boolean': return typeof value === 'boolean';
    case 'codes': return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length;
  }
}

/** The setting's value for this company: its company entry, else the common value; undefined when not set. */
export function settingFor(settings: EngineSettings | undefined, key: string, companyCode: string | undefined): SettingValue | undefined {
  const item = (settings?.items ?? []).find(s => s.key === key);
  if (!item) return undefined;
  const own = companyCode === undefined ? undefined : (item.companies ?? []).find(c => c.companyCodes.includes(companyCode));
  return own ? own.value : item.value;
}
