// The field editor's draft (F8-3, docs/framework/design/F8-fields.md §7). Pure: every published field gets an editable draft
// (labels, required, length, choices, hidden), new fields are drafts of their own, and the change list the server takes
// (§5) is worked out from the drafts. Problems here are hints so the admin sees them early; the server checks everything again.
export type Locale = 'ko-KR' | 'en-US';
export const LOCALES: readonly Locale[] = ['ko-KR', 'en-US'];
export type Labels = Record<Locale, string>;
export const EDITABLE_TYPES = ['text', 'integer', 'decimal', 'date', 'datetime', 'boolean', 'enum'] as const;
export const FIELD_KEY = /^[a-z][a-z0-9_]{0,59}$/;
export const OPTION_CODE = /^[A-Z][A-Z0-9_]{0,49}$/;
export const TEXT_MAX = 4000;
/** F10-1: input formats of text fields; numbers take a range. */
export const FORMATS = ['email', 'phone', 'url', 'bizno', 'zip', 'user'] as const;
export const RANGE_TYPES = ['integer', 'decimal'];

export interface Option { code: string; labels: Labels; active: boolean }
export interface ModelField {
  key: string; type: string; label: string; labels: Labels; required: boolean; system: boolean; hidden: boolean;
  maxLength?: number; precision?: number; scale?: number; options?: Option[]; uses: string[]; workflowState?: boolean;
  format?: string; min?: number; max?: number;
  /** F13-3: the companies (codes) that use the field; absent: every company. */
  companyCodes?: string[];
}
export interface FieldEditorModel {
  object: string; label: string; locales: Locale[]; fields: ModelField[];
  screens: { key: string; sections: { id: string; label: string }[] }[]; publishedVersionId: number; canPublish: boolean;
  /** F13-3: the editor's company, and every company code the settings name (the usage table's columns). */
  companyCode?: string; companyCodes?: string[];
}
/** F13-3: company codes as typed (comma or space separated); empty means every company. */
export const COMPANY_CODE = /^[A-Za-z0-9_-]{1,30}$/;
export const companiesIn = (text: string): string[] => [...new Set(text.split(/[\s,]+/).filter(Boolean))].sort();
export const companiesText = (codes: readonly string[] | undefined): string => (codes ?? []).join(', ');
const badCompanies = (text: string) => companiesIn(text).some(c => !COMPANY_CODE.test(c));
/** `toEnum` (F10-3): the choices of a text field being turned into a choice field. */
export interface FieldDraft { labels: Labels; required: boolean; maxLength: string; options?: Option[]; hidden: boolean; format: string; min: string; max: string; toEnum?: Option[]; companies: string }
export interface NewFieldDraft { key: string; type: string; required: boolean; labels: Labels; maxLength: string; options: Option[]; place: { screen: string; section: string }[]; companies: string }
export type FieldChange = Record<string, unknown> & { op: string };
export type Problem = 'key' | 'keyTaken' | 'label' | 'options' | 'optionCode' | 'length' | 'place' | 'range' | 'companies';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const lengthText = (n: number | undefined) => (n === undefined ? '' : String(n));
const numberOut = (s: string) => (s.trim() === '' ? null : Number(s));
const badNumber = (s: string) => s.trim() !== '' && !Number.isFinite(Number(s));

export function draftsOf(model: FieldEditorModel): Record<string, FieldDraft> {
  return Object.fromEntries(model.fields.map(f => [f.key, {
    labels: { ...f.labels }, required: f.required, maxLength: lengthText(f.maxLength), hidden: f.hidden,
    format: f.format ?? '', min: lengthText(f.min), max: lengthText(f.max), companies: companiesText(f.companyCodes),
    ...(f.options ? { options: f.options.map(o => ({ ...o, labels: { ...o.labels } })) } : {}),
  }]));
}

/** A new field is used by the editor's company only (F13-3); the admin may widen it. */
export const newField = (companyCode?: string): NewFieldDraft => ({ key: '', type: 'text', required: false, labels: { 'ko-KR': '', 'en-US': '' }, maxLength: '', options: [], place: [], companies: companyCode ?? '' });
export const newOption = (): Option => ({ code: '', labels: { 'ko-KR': '', 'en-US': '' }, active: true });

/** Why a field cannot be hidden, or undefined when it can. */
export function hideBlock(f: ModelField): 'system' | 'required' | 'used' | undefined {
  if (f.system) return 'system';
  if (f.required) return 'required';
  return f.uses.length || f.workflowState ? 'used' : undefined;
}

const trimmed = (l: Labels): Labels => ({ 'ko-KR': l['ko-KR'].trim(), 'en-US': l['en-US'].trim() });
const optionsOut = (list: Option[]) => list.map(o => ({ code: o.code.trim(), labels: trimmed(o.labels), active: o.active }));
const lengthOut = (s: string) => (s.trim() === '' ? null : Number(s));

/** The change list for the server, in a fixed order: new fields first, then each published field's changes. */
export function changesOf(model: FieldEditorModel, drafts: Record<string, FieldDraft>, added: readonly NewFieldDraft[]): FieldChange[] {
  const out: FieldChange[] = added.map(n => ({
    op: 'add',
    field: { key: n.key.trim(), type: n.type, required: n.required, ...(n.type === 'text' && n.maxLength.trim() ? { maxLength: Number(n.maxLength) } : {}), companyCodes: companiesIn(n.companies) },
    labels: trimmed(n.labels), ...(n.type === 'enum' ? { options: optionsOut(n.options) } : {}), ...(n.place.length ? { place: n.place } : {}),
  }));
  for (const f of model.fields) {
    const d = drafts[f.key];
    if (!d) continue;
    if (!same(trimmed(d.labels), f.labels)) out.push({ op: 'label', key: f.key, labels: trimmed(d.labels) });
    if (f.hidden !== d.hidden) { out.push({ op: d.hidden ? 'hide' : 'show', key: f.key }); if (d.hidden) continue; }
    if (!f.system && !same(companiesIn(d.companies), f.companyCodes ?? [])) out.push({ op: 'companies', key: f.key, companyCodes: companiesIn(d.companies) });
    if (f.required && !d.required) out.push({ op: 'optional', key: f.key });
    if (d.toEnum && f.type === 'text') { out.push({ op: 'type', key: f.key, to: 'enum', options: optionsOut(d.toEnum) }); continue; }
    if (d.maxLength !== lengthText(f.maxLength)) out.push({ op: 'length', key: f.key, maxLength: lengthOut(d.maxLength) });
    if (d.options && f.options && !same(optionsOut(d.options), f.options)) out.push({ op: 'options', key: f.key, options: optionsOut(d.options) });
    const check: Record<string, unknown> = {};
    if (d.format !== (f.format ?? '')) check.format = d.format || null;
    if (d.min !== lengthText(f.min)) check.min = numberOut(d.min);
    if (d.max !== lengthText(f.max)) check.max = numberOut(d.max);
    if (Object.keys(check).length) out.push({ op: 'check', key: f.key, ...check });
  }
  return out;
}

function optionProblems(list: Option[], out: Problem[]) {
  if (!list.length) out.push('options');
  const codes = list.map(o => o.code.trim());
  if (codes.some((c, i) => !OPTION_CODE.test(c) || codes.indexOf(c) !== i)) out.push('optionCode');
  if (list.some(o => LOCALES.some(l => !o.labels[l].trim()))) out.push('label');
}
const badLength = (s: string, min: number) => s.trim() !== '' && (!/^[0-9]+$/.test(s.trim()) || Number(s) < min || Number(s) > TEXT_MAX);

/** Hints per field key (new fields by their draft key, or `#n` while the key is empty). */
export function problemsOf(model: FieldEditorModel, drafts: Record<string, FieldDraft>, added: readonly NewFieldDraft[]): { key: string; problem: Problem }[] {
  const out: { key: string; problem: Problem }[] = [];
  const taken = new Set(model.fields.map(f => f.key));
  added.forEach((n, i) => {
    const key = n.key.trim() || `#${i + 1}`, list: Problem[] = [];
    if (!FIELD_KEY.test(n.key.trim()) || n.key.trim().startsWith('x_')) list.push('key');
    else if (taken.has(n.key.trim()) || added.some((m, j) => j < i && m.key.trim() === n.key.trim())) list.push('keyTaken');
    if (LOCALES.some(l => !n.labels[l].trim())) list.push('label');
    if (n.type === 'enum') optionProblems(n.options, list);
    if (n.type === 'text' && badLength(n.maxLength, 1)) list.push('length');
    if (badCompanies(n.companies)) list.push('companies');
    if (n.required && !n.place.some(p => model.screens.some(s => s.key === p.screen && /create/.test(p.screen)))) list.push('place');
    for (const p of [...new Set(list)]) out.push({ key, problem: p });
  });
  for (const f of model.fields) {
    const d = drafts[f.key], list: Problem[] = [];
    if (!d) continue;
    if (LOCALES.some(l => !d.labels[l].trim())) list.push('label');
    if (f.type === 'text' && (badLength(d.maxLength, 1) || (d.maxLength.trim() !== '' && Number(d.maxLength) < (f.maxLength ?? TEXT_MAX)))) list.push('length');
    if (d.options && f.options && !same(d.options, f.options)) optionProblems(d.options, list);
    if (d.toEnum) optionProblems(d.toEnum, list);
    if (badCompanies(d.companies)) list.push('companies');
    if (badNumber(d.min) || badNumber(d.max) || (d.min.trim() && d.max.trim() && Number(d.min) > Number(d.max))) list.push('range');
    for (const p of [...new Set(list)]) out.push({ key: f.key, problem: p });
  }
  return out;
}
