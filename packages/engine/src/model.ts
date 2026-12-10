// loadRuntimeModel: metadata file contents -> a validated, read-only model. No IO: the caller passes the files (G07).
import { bundleFromFiles, validateBundle } from '@dio-crm/contracts/metadata';
import type { FieldDef, Issue, MetadataBundle, MetadataFile, ObjectBundle, RowAccessRule } from '@dio-crm/contracts/metadata';
import { checkRules } from './rules/check';
import type { RuleIssue } from './rules/check';

export interface CodeValue { code: string; labelKey: string; active: boolean; order: number; parent?: string }

export interface RuntimeModel {
  readonly bundle: MetadataBundle;
  objectKeys(): string[];
  object(key: string): ObjectBundle | undefined;
  /** Finds a field by key or by one of its aliases. */
  field(objectKey: string, fieldKey: string): FieldDef | undefined;
  /** The translated text, or undefined when the key has no text in that locale. */
  term(termKey: string, locale: string): string | undefined;
  codeValues(group: string): CodeValue[];
  /** Row access rules of access.json, field aliases resolved to field keys; [] (no access) when the object has none. */
  rowAccess(objectKey: string): RowAccessRule[];
  /** F13-304: the company's common codes of an ERP main code (fields with commonCode); absent: none. */
  commonCodes?(mainCd: string): CommonCodeValue[];
}

/** F13-304: one common code as a field offers it; `code` is the ERP code (main + sub), `names` by locale. */
export interface CommonCodeValue { code: string; names: Readonly<Record<string, string>>; active: boolean; order: number }

/** Where an enum field or action input takes its choices: a metadata code group, or (F13-304) the company's common codes. */
export interface CodeRef { enumCodeGroup?: string; codeGroup?: string; commonCode?: string }

/** The choices that are on, in order: the code and its label (a metadata term key is given to `text`, a common code is named in `locale`). */
export function activeChoices(model: RuntimeModel, ref: CodeRef, locale: string, text: (key: string) => string): { code: string; label: string }[] {
  if (ref.commonCode) return (model.commonCodes?.(ref.commonCode) ?? []).filter(c => c.active).map(c => ({ code: c.code, label: c.names[locale] ?? c.names[FALLBACK_LOCALE] ?? c.code }));
  const group = ref.enumCodeGroup ?? ref.codeGroup;
  return group ? model.codeValues(group).filter(c => c.active).map(c => ({ code: c.code, label: text(c.labelKey) })) : [];
}
/** The codes an enum value may take. */
export const activeCodes = (model: RuntimeModel, ref: CodeRef): string[] => activeChoices(model, ref, FALLBACK_LOCALE, k => k).map(c => c.code);
/** A common code without a name in the locale shows its name in this one. */
const FALLBACK_LOCALE = 'en-US';

/** F13-304: the same model, whose commonCode fields read these codes (the caller reads them for the actor's company). */
export function withCommonCodes(model: RuntimeModel, codes: (mainCd: string) => readonly CommonCodeValue[]): RuntimeModel {
  return Object.assign(Object.create(model) as RuntimeModel, {
    commonCodes: (mainCd: string) => [...codes(mainCd)].sort((a, b) => a.order - b.order),
  });
}

/** A load problem: a metamodel issue (contracts) or one of the engine's own rule checks (F7, E01-E04). */
export type LoadIssue = Issue | RuleIssue;
export interface RuntimeLoad { model?: RuntimeModel; issues: LoadIssue[] }

export function loadRuntimeModel(files: MetadataFile[]): RuntimeLoad {
  const loaded = bundleFromFiles(files);
  const issues: LoadIssue[] = [...loaded.issues];
  if (loaded.bundle) issues.push(...validateBundle(loaded.bundle));
  // The engine's rule checks only once the bundle itself is sound (their names are known to exist).
  if (loaded.bundle && !issues.some(i => i.severity === 'error')) issues.push(...checkRules(loaded.bundle));
  if (!loaded.bundle || issues.some(i => i.severity === 'error')) return { issues };
  return { model: buildModel(loaded.bundle), issues };
}

function buildModel(bundle: MetadataBundle): RuntimeModel {
  const objects = new Map(bundle.objects.map(o => [o.object.key, o] as const));
  const fields = new Map<string, Map<string, FieldDef>>();
  for (const o of bundle.objects) {
    const byKey = new Map<string, FieldDef>();
    for (const f of o.object.fields) for (const name of [f.key, ...f.aliases]) if (!byKey.has(name)) byKey.set(name, f);
    fields.set(o.object.key, byKey);
  }
  const texts = new Map<string, string>();
  for (const t of bundle.terms?.translations ?? []) texts.set(`${t.locale}\u0000${t.termKey}`, t.text);
  const groups = new Map((bundle.codes?.groups ?? []).map(g => [g.key, g.values] as const));
  return {
    bundle,
    objectKeys: () => [...objects.keys()].sort(),
    object: key => objects.get(key),
    field: (objectKey, fieldKey) => fields.get(objectKey)?.get(fieldKey),
    term: (termKey, locale) => texts.get(`${locale}\u0000${termKey}`),
    rowAccess: objectKey => (objects.get(objectKey)?.access?.rules ?? []).map(rule => canonical(rule, fields.get(objectKey))),
    codeValues: group => [...(groups.get(group) ?? [])].sort((a, b) => a.order - b.order),
  };
}

/** Rewrites an aliased ownerField / unitField to the field key, so rows are read by their real column. */
function canonical(rule: RowAccessRule, byKey: Map<string, FieldDef> | undefined): RowAccessRule {
  const real = (name: string) => byKey?.get(name)?.key ?? name;
  if (rule.kind === 'own' || rule.kind === 'members' || rule.kind === 'subtree') return { ...rule, ownerField: real(rule.ownerField) };
  if (rule.kind === 'unit') return { ...rule, unitField: real(rule.unitField) };
  if (rule.kind === 'all' && rule.where) return { ...rule, where: { ...rule.where, field: real(rule.where.field) } };
  return { ...rule };
}
