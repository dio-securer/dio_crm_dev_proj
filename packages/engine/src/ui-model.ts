// buildUiModel: the published model of one object as the screens need it (F2-5): labels already translated, keys
// already canonical, screens and views in display order. Pure. It carries settings only: no rows, no access rules.
import { actionFeatureOn } from './records/actions';
import { REQUIRED_LOCALES, isCreateScreen } from '@dio-crm/contracts/metadata';
import type { FieldDef, FieldFormat, FilesSetting, ObjectBundle } from '@dio-crm/contracts/metadata';
import { activeChoices } from './model';
import type { RuntimeModel } from './model';
import { readOnlyFields } from './records/validate';
import { titleFieldOf } from './records/titles';

/** `parent` (F10-2): the code of the field above this option belongs under. */
export interface UiOption { code: string; label: string; parent?: string }
export interface UiField {
  key: string; type: string; label: string; required: boolean; system: boolean;
  /** The API refuses to write this field (a system field, or read-only on some screen). */
  readOnly: boolean; deprecated: boolean;
  maxLength?: number; precision?: number; scale?: number; options?: UiOption[]; referenceObject?: string;
  /** F10-1: the input format of a text field and the range of a number field, checked again by the server. */
  format?: FieldFormat; min?: number; max?: number;
  /** F10-2: the enum field above; only options whose `parent` is its value are offered. */
  dependsOn?: string;
  /** F11-2: the referenced object names its records (titleField), so the screen offers a picker by name. */
  lookup?: true;
}
export interface UiScreenField { key: string; sectionId: string; label: string; visible: boolean; required: boolean; readOnly: boolean; order: number }
export interface UiScreen {
  key: string; create: boolean;
  tabs: { id: string; label: string; order: number }[];
  sections: { id: string; tabId: string; title: string; order: number; columns: number }[];
  fields: UiScreenField[];
}
export interface UiListView { key: string; label: string; columns: string[]; sort: { field: string; direction: 'ASC' | 'DESC' }[]; pageSize: number }
/** Records of `object` whose reference field `field` points at a record of this object. */
/** An engine action the screen offers as a button (F3-6); the server checks permission and condition again when it runs. */
/** `within` (F11-1): a reference input lists only records whose `field` is the value of the other input `input`. */
export interface UiActionInput { key: string; label: string; type: 'text' | 'reference' | 'enum' | 'date' | 'datetime' | 'boolean'; referenceObject?: string; within?: { input: string; field: string }; lookup?: true; required: boolean; maxLength?: number; options?: UiOption[] }
/** `creates` (F11-3): the objects the action's create steps make, so a screen can offer it as "add one" next to that list. */
export interface UiAction { key: string; label: string; confirm: string; permission: string; inputs: UiActionInput[]; creates?: string[] }
/** `view` (F11-3): the child's list view named `related`, whose sort and filter the related list follows; such a list is
 * also previewed in the narrow-screen summary. */
export const RELATED_VIEW = 'related';
export interface UiRelated { object: string; field: string; label: string; fieldLabel: string; view?: string }
export interface UiModel {
  locale: string;
  object: { key: string; label: string; pluralLabel: string };
  fields: UiField[];
  screens: UiScreen[];
  listViews: UiListView[];
  related: UiRelated[];
  /** Engine actions (with steps) of the object; narrowed to what the actor may run by uiForActor. */
  actions: UiAction[];
  /** Fixed screen texts (buttons, error messages): every term whose key starts with `engine.`, and the object's own `<object>.text.` terms (F15-6). */
  texts: Record<string, string>;
  /** Admin rules (F7): conditions with field keys, tightening effects only, the message in the locale. The server enforces them again. */
  rules?: UiRule[];
  /** F10-4: the workflow's states in order and, per state, the key fields shown under the stage bar; absent when the workflow is off. */
  stages?: UiStages;
  /** F14-3: records of the object take attached files. F15-4: `latest` keeps one current file (per kind), `kinds` the upload
   * choices, `shareOffWhen` records (enum field, codes) without a share button. */
  files?: UiFiles;
  /** F15-2: records of the object take comments. */
  comments?: { enabled: true };
  /** F16-4: child records edited as rows of one table on the detail screen (the child's own screen model gives the columns' fields). */
  lines?: UiLines[];
}
export interface UiFiles { enabled: true; latest?: true; kinds?: { code: string; label: string }[]; shareOffWhen?: { field: string; values: string[] } }
export interface UiLines { object: string; via: string; label: string; columns: string[]; numberField?: string; split?: { amount: string; of: string } }
/** `ends`: states no transition leaves (the closing stages, shown last). */
export interface UiStages { field: string; states: string[]; ends: string[]; details: { state: string; keyFields: string[]; guide?: string }[] }
export type UiRuleEffect = 'hidden' | 'required' | 'readOnly' | 'actionOff';
export interface UiRule { id: string; trigger: 'DISPLAY' | 'SAVE' | 'ACTION'; condition: unknown; effects: { target: string; effect: UiRuleEffect }[]; message: string }

export const UI_TEXT_PREFIX = 'engine.';
export const isUiLocale = (locale: unknown): locale is string => typeof locale === 'string' && REQUIRED_LOCALES.includes(locale);
const byOrder = <T extends { order: number }>(list: readonly T[]) => [...list].sort((a, b) => a.order - b.order);

function uiField(model: RuntimeModel, f: FieldDef, text: (key: string) => string, readOnly: ReadonlySet<string>, locale: string): UiField {
  const out: UiField = { key: f.key, type: f.type, label: text(f.labelKey), required: f.required, system: f.system, readOnly: f.system || readOnly.has(f.key), deprecated: f.deprecated !== undefined };
  if (f.maxLength !== undefined) out.maxLength = f.maxLength;
  if (f.precision !== undefined) out.precision = f.precision;
  if (f.scale !== undefined) out.scale = f.scale;
  if (f.referenceObject !== undefined) out.referenceObject = f.referenceObject;
  if (f.referenceObject !== undefined && titleFieldOf(model, f.referenceObject)) out.lookup = true;
  if (f.format !== undefined) out.format = f.format;
  if (f.min !== undefined) out.min = f.min;
  if (f.max !== undefined) out.max = f.max;
  if (f.dependsOn !== undefined) out.dependsOn = f.dependsOn;
  if (f.type === 'enum' && f.enumCodeGroup) out.options = model.codeValues(f.enumCodeGroup).filter(c => c.active).map(c => ({ code: c.code, label: text(c.labelKey), ...(c.parent !== undefined ? { parent: c.parent } : {}) }));
  if (f.type === 'enum' && f.commonCode) out.options = activeChoices(model, f, locale, text);
  return out;
}

function uiScreens(model: RuntimeModel, ob: ObjectBundle, text: (key: string) => string): UiScreen[] {
  const real = (name: string) => model.field(ob.object.key, name)?.key ?? name;
  return ob.screens.map(({ screen, fields }) => ({
    key: screen.screenKey,
    create: isCreateScreen(screen.screenKey),
    tabs: byOrder(screen.tabs).map(t => ({ id: t.id, label: text(t.labelKey), order: t.order })),
    sections: byOrder(screen.sections).map(s => ({ id: s.id, tabId: s.tabId, title: text(s.titleKey), order: s.order, columns: s.columns })),
    fields: byOrder(fields.fields).map(f => ({ key: real(f.key), sectionId: f.sectionId, label: text(f.labelKey), visible: f.visible, required: f.required, readOnly: f.readOnly, order: f.order })),
  }));
}

/** Reference fields of any object that point at `objectKey`, in object then field order. */
function uiFiles(model: RuntimeModel, files: FilesSetting, text: (key: string) => string, real: (name: string) => string): UiFiles {
  return { enabled: true, ...(files.mode === 'latest' ? { latest: true as const } : {}),
    ...(files.kinds ? { kinds: model.codeValues(files.kinds).filter(c => c.active).map(c => ({ code: c.code, label: text(c.labelKey) })) } : {}),
    ...(files.shareOffWhen ? { shareOffWhen: { field: real(files.shareOffWhen.field), values: [...files.shareOffWhen.values] } } : {}) };
}
function related(model: RuntimeModel, objectKey: string, text: (key: string) => string): UiRelated[] {
  const out: UiRelated[] = [];
  for (const key of model.objectKeys()) {
    const other = model.object(key)!.object;
    for (const f of other.fields) {
      if (f.type !== 'reference' || f.referenceObject !== objectKey || f.deprecated) continue;
      const view = model.object(key)!.listViews?.views.some(v => v.key === RELATED_VIEW) ? { view: RELATED_VIEW } : {};
      out.push({ object: other.key, field: f.key, label: text(other.pluralLabelKey), fieldLabel: text(f.labelKey), ...view });
    }
  }
  return out;
}

/** Undefined when the object is not in the model or the locale is not one every label is translated into. */
export function buildUiModel(model: RuntimeModel, objectKey: string, locale: string): UiModel | undefined {
  const ob = model.object(objectKey);
  if (!ob || !isUiLocale(locale)) return undefined;
  const text = (key: string) => model.term(key, locale) ?? key;
  const readOnly = readOnlyFields(model, objectKey);
  const real = (name: string) => model.field(objectKey, name)?.key ?? name;
  const texts: Record<string, string> = {};
  for (const t of model.bundle.terms?.translations ?? []) if (t.locale === locale && (t.termKey.startsWith(UI_TEXT_PREFIX) || t.termKey.startsWith(`${objectKey}.text.`))) texts[t.termKey] = t.text;
  return {
    locale,
    object: { key: ob.object.key, label: text(ob.object.labelKey), pluralLabel: text(ob.object.pluralLabelKey) },
    fields: ob.object.fields.map(f => uiField(model, f, text, readOnly, locale)),
    screens: uiScreens(model, ob, text),
    listViews: (ob.listViews?.views ?? []).map(v => ({ key: v.key, label: text(v.labelKey), columns: v.columns.map(real), sort: v.sort.map(s => ({ field: real(s.field), direction: s.direction })), pageSize: v.pageSize })),
    related: related(model, objectKey, text),
    actions: (ob.actions?.actions ?? []).filter(a => a.enabled && a.steps?.length && actionFeatureOn(model, a)).map(a => ({
      key: a.key, label: text(a.labelKey), confirm: text(a.confirmKey), permission: a.permission,
      ...(a.steps!.some(s => s.kind === 'create') ? { creates: [...new Set(a.steps!.flatMap(s => (s.kind === 'create' ? [s.object] : [])))] } : {}),
      inputs: (a.inputs ?? []).map(i => ({ key: i.key, label: text(i.labelKey), type: i.type, required: i.required, ...(i.referenceObject ? { referenceObject: i.referenceObject, ...(titleFieldOf(model, i.referenceObject) ? { lookup: true as const } : {}) } : {}), ...(i.within ? { within: { ...i.within } } : {}), ...(i.maxLength ? { maxLength: i.maxLength } : {}),
        ...(i.codeGroup || i.commonCode ? { options: activeChoices(model, i, locale, text) } : {}) })),
    })),
    texts,
    ...(ob.object.files?.enabled ? { files: uiFiles(model, ob.object.files, text, real) } : {}),
    ...(ob.object.comments?.enabled ? { comments: { enabled: true as const } } : {}),
    ...(ob.object.lines?.length ? { lines: ob.object.lines.map(l => ({ object: l.object, via: l.via, label: text(model.object(l.object)?.object.pluralLabelKey ?? ''), columns: [...l.columns],
      ...(l.numberField ? { numberField: l.numberField } : {}), ...(l.split ? { split: { ...l.split } } : {}) })) } : {}),
    ...(ob.workflow?.enabled ? { stages: {
      field: real('status'), states: ob.workflow.states, ends: ob.workflow.states.filter(st => !ob.workflow!.transitions.some(t => t.from === st)),
      details: (ob.workflow.stateDetails ?? []).map(d => ({ state: d.state, keyFields: d.keyFields.map(real), ...(d.guideKey ? { guide: text(d.guideKey) } : {}) })),
    } } : {}),
    rules: (ob.rules?.rules ?? []).map(r => ({
      id: r.id, trigger: r.trigger, condition: canonicalCondition(r.condition, real), message: text(r.errorKey),
      effects: r.effects.flatMap(e => {
        const target = e.actionEnabled !== undefined ? e.target : real(e.target);
        return ([['hidden', e.visible === false], ['required', e.required === true], ['readOnly', e.readOnly === true], ['actionOff', e.actionEnabled === false]] as const)
          .filter(([, on]) => on).map(([effect]) => ({ target, effect }));
      }),
    })),
  };
}

/** A condition with every `field` alias replaced by its field key, so the screen compares against record keys. */
function canonicalCondition(node: unknown, real: (name: string) => string): unknown {
  if (Array.isArray(node)) return node.map(n => canonicalCondition(n, real));
  if (!node || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === 'field' && typeof v === 'string' ? real(v) : canonicalCondition(v, real)]));
}
