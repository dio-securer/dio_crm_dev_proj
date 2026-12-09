// Applying the field editor's change list to the published files (F8-1, docs/framework/design/F8-fields.md §2-§5). Pure:
// files in, files out, every refusal listed. Only what keeps stored values valid is allowed: add a field, rename it, make a
// required field optional, lengthen a text, add or rename or retire choices, hide (deprecate) a field nobody else uses,
// show it again. The caller then runs the load checks and the comparison with the published version (ADR 0004).
import { REQUIRED_LOCALES, canonicalJson, fieldEntryFiles, fitsLimits, isScreenFile, namespaceOf, screenEntryFiles } from '@dio-crm/contracts/metadata';
import type { FieldDef, MetadataBundle, MetadataFile } from '@dio-crm/contracts/metadata';
import { STATE_FIELD } from '../records/workflow';
import { fieldUses } from './field-uses';
import { FIELD_OPS, MAX_CHANGES, TEXT_MAX, checkOf, companiesOf, isPlain, labelsOf, lengthOf, newFieldOf, optionsOf } from './field-edit-input';
import type { FieldRefusal, FieldRefusalReason, Labels, OptionInput } from './field-edit-input';

/** `typeChanges` (F10-3): the fields that became enums, with their code group, for the check of the stored values. */
export interface FieldEditResult { files: MetadataFile[]; refusals: FieldRefusal[]; notes: FieldRefusal[]; typeChanges?: { key: string; group: string }[] }
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const objectDir = (objectKey: string) => `metadata/objects/${objectKey}`;
export const codePath = (group: string) => `metadata/codes/${group}.json`;
const termFile = (locale: string, key: string) => `metadata/terms/${locale}/${namespaceOf(key)}.json`;

/** The published files, parsed when first touched; only touched files are written back. */
class FileSet {
  private readonly parsed = new Map<string, Json>();
  private readonly touched = new Set<string>();
  constructor(private readonly files: readonly MetadataFile[]) {}
  has(path: string) { return this.parsed.has(path) || this.files.some(f => f.path === path); }
  get(path: string): Json { if (!this.parsed.has(path)) { const f = this.files.find(x => x.path === path); this.parsed.set(path, f ? JSON.parse(f.content) : undefined); } return this.parsed.get(path); }
  set(path: string, value: Json) { this.parsed.set(path, value); this.touched.add(path); }
  edit(path: string) { const v = this.get(path); this.touched.add(path); return v; }
  paths(prefix: string) { return this.files.map(f => f.path).filter(p => p.startsWith(prefix)).sort(); }
  result(): MetadataFile[] {
    const out = this.files.filter(f => !this.touched.has(f.path)).map(f => ({ path: f.path, content: f.content }));
    for (const p of this.touched) out.push({ path: p, content: canonicalJson(this.parsed.get(p)) });
    return out;
  }
  term(key: string, labels: Labels) {
    for (const l of REQUIRED_LOCALES) { const p = termFile(l, key); const map = this.get(p) ?? {}; map[key] = labels[l]; this.set(p, map); }
  }
}

/** `creator` (F13-3): the company code of the editor; a new field without companyCodes is used by that company only. */
export function applyFieldChanges(files: readonly MetadataFile[], bundle: MetadataBundle, objectKey: string, changes: unknown, today: string, creator?: string): FieldEditResult {
  const refusals: FieldRefusal[] = [], notes: FieldRefusal[] = [];
  const refuse = (path: string, reason: FieldRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  const ob = bundle.objects.find(o => o.object.key === objectKey);
  if (!ob || !Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) { refuse('/', 'SCHEMA'); return { files: [...files], refusals, notes }; }
  const set = new FileSet(files), dir = objectDir(objectKey);
  const fieldFiles = set.has(`${dir}/fields.json`) ? [`${dir}/fields.json`] : set.paths(`${dir}/fields/`);
  const fileOf = (key: string) => fieldFiles.find(p => (set.get(p)?.fields ?? []).some((f: FieldDef) => f.key === key));
  const defOf = (key: string): Json => { const p = fileOf(key); return p ? set.edit(p).fields.find((f: FieldDef) => f.key === key) : undefined; };
  const names = (key: string) => { const f = ob.object.fields.find(x => x.key === key); return new Set([key, ...(f?.aliases ?? [])]); };
  // F10-5: screens are edited joined (one file or chunks) and written back whole, as one file or chunks, when touched.
  const screens = new Map<string, Json>();
  const screenOf = (screenKey: string): Json => { if (!screens.has(screenKey)) screens.set(screenKey, structuredClone(ob.screens.find(s => s.screen.screenKey === screenKey))); return screens.get(screenKey); };
  const screenKeys = ob.screens.map(s => s.screen.screenKey);
  const uses = fieldUses(bundle, objectKey);
  const groups = new Set((bundle.codes?.groups ?? []).map(g => g.key));
  const taken = new Set(ob.object.fields.flatMap(f => [f.key, ...f.aliases]));
  const seen = new Set<string>(), added = new Set<string>(), typeChanges: { key: string; group: string }[] = [];

  const writeOptions = (group: string, field: string, options: OptionInput[], old: Json[] = []) => {
    const values = options.map((o, order) => {
      const was = old.find(v => v.code === o.code);
      const labelKey = was?.labelKey ?? `${objectKey}.${field}.${o.code}`;
      set.term(labelKey, o.labels);
      return { active: o.active !== false, code: o.code, labelKey, order };
    });
    set.set(codePath(group), { key: group, values });
  };
  const fromLayout = (key: string, alsoRequired?: boolean) => {
    const n = names(key);
    for (const k of screenKeys) {
      const entry = screenOf(k);
      if (alsoRequired) entry.fields.fields.forEach((f: Json) => { if (n.has(f.key)) f.required = false; });
      else entry.fields.fields = entry.fields.fields.filter((f: Json) => !n.has(f.key));
    }
    const lv = `${dir}/list-views.json`;
    if (!alsoRequired && set.has(lv)) for (const v of set.edit(lv).views ?? []) {
      v.columns = (v.columns ?? []).filter((c: string) => !n.has(c));
      if (v.sort) v.sort = v.sort.filter((s: Json) => !n.has(s.field));
    }
  };

  changes.forEach((c, i) => {
    const path = `changes[#${i}]`;
    if (!isPlain(c) || typeof c.op !== 'string' || !FIELD_OPS.includes(c.op)) return refuse(path, 'SCHEMA');
    if (c.op === 'add') {
      const before = refusals.length;
      const field = newFieldOf(c.field, `${path}/field`, refuse);
      const labels = labelsOf(c.labels);
      if (!labels) refuse(`${path}/labels`, 'LABEL');
      if (!field) return;
      if (taken.has(field.key) || added.has(field.key)) return refuse(`${path}/field/key`, 'KEY_TAKEN', field.key);
      const group = `${objectKey}_${field.key}`;
      const options = field.type === 'enum' ? optionsOf(c.options, `${path}/options`, refuse) : undefined;
      if (field.type !== 'enum' && c.options !== undefined) refuse(`${path}/options`, 'NOT_ENUM');
      if (field.type === 'enum' && groups.has(group)) refuse(`${path}/field/key`, 'KEY_TAKEN', group);
      const place = c.place === undefined ? [] : Array.isArray(c.place) ? c.place : null;
      const spots: { screen: string; section: string }[] = [];
      (place ?? [null]).forEach((s: unknown, j: number) => {
        const entry = isPlain(s) ? ob.screens.find(x => x.screen.screenKey === s.screen) : undefined;
        if (!entry || !isPlain(s) || !entry.screen.sections.some(x => x.id === s.section) || spots.some(x => x.screen === entry.screen.screenKey)) return refuse(`${path}/place[#${j}]`, 'PLACE');
        spots.push({ screen: entry.screen.screenKey, section: s.section as string });
      });
      if (!labels || refusals.length > before) return;
      added.add(field.key);
      const labelKey = `${objectKey}.field.${field.key}`;
      const target = fieldFiles[fieldFiles.length - 1] ?? `${dir}/fields.json`;
      const file = set.get(target) ?? { fields: [] };
      file.fields.push({ aliases: [], key: field.key, labelKey, required: field.required === true, system: false, type: field.type,
        ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {}), ...(field.precision !== undefined ? { precision: field.precision } : {}),
        ...(field.scale !== undefined ? { scale: field.scale } : {}), ...(field.type === 'enum' ? { enumCodeGroup: group } : {}),
        ...(field.format ? { format: field.format } : {}), ...(field.min !== undefined ? { min: field.min } : {}), ...(field.max !== undefined ? { max: field.max } : {}) });
      const companies = field.companyCodes ?? (creator ? [creator] : []);
      if (companies.length) file.fields[file.fields.length - 1].companyCodes = companies;
      set.set(target, file);
      set.term(labelKey, labels);
      if (options) writeOptions(group, field.key, options);
      for (const s of spots) {
        const entry = screenOf(s.screen), list = entry.fields.fields as Json[];
        const order = Math.max(-1, ...list.filter(f => f.sectionId === s.section).map(f => f.order)) + 1;
        list.push({ key: field.key, labelKey, order, readOnly: false, required: field.required === true, sectionId: s.section, visible: true });
      }
      return;
    }
    const key = typeof c.key === 'string' ? c.key : '';
    const now = ob.object.fields.find(f => f.key === key);
    if (!now) return refuse(`${path}/key`, added.has(key) ? 'TWICE' : 'NOT_FOUND', key || undefined);
    if (seen.has(`${c.op}:${key}`) || (c.op === 'hide' && seen.has(`show:${key}`)) || (c.op === 'show' && seen.has(`hide:${key}`))) return refuse(path, 'TWICE', key);
    seen.add(`${c.op}:${key}`);
    if (now.deprecated && !['label', 'show'].includes(c.op)) return refuse(path, 'HIDDEN', key);
    if (now.system && c.op !== 'label') return refuse(path, 'SYSTEM', key);
    const def = defOf(key);
    if (c.op === 'label') {
      const labels = labelsOf(c.labels);
      if (!labels) return refuse(`${path}/labels`, 'LABEL');
      return set.term(now.labelKey, labels);
    }
    if (c.op === 'optional') {
      if (!now.required) return refuse(path, 'NOT_REQUIRED', key);
      def.required = false;
      return fromLayout(key, true);
    }
    if (c.op === 'length') {
      const next = lengthOf(c.maxLength), was = now.maxLength ?? TEXT_MAX;
      if (now.type !== 'text' || next === undefined || (next ?? TEXT_MAX) < was) return refuse(`${path}/maxLength`, 'LENGTH', key);
      if (next === null) delete def.maxLength; else def.maxLength = next;
      return;
    }
    if (c.op === 'options') {
      if (now.type !== 'enum' || !now.enumCodeGroup) return refuse(path, 'NOT_ENUM', key);
      if (ob.workflow && key === STATE_FIELD) return refuse(path, 'OPTIONS_WORKFLOW', key);
      const options = optionsOf(c.options, `${path}/options`, refuse);
      if (!options) return;
      const group = now.enumCodeGroup, old: Json[] = set.get(codePath(group))?.values ?? [];
      const gone = old.filter(v => !options.some(o => o.code === v.code)).map(v => v.code);
      if (gone.length) return refuse(`${path}/options`, 'OPTION_REMOVED', gone.join(','));
      writeOptions(group, key, options, old);
      const others = bundle.objects.flatMap(o => o.object.fields.filter(f => f.enumCodeGroup === group && !(o.object.key === objectKey && f.key === key)).map(f => `${o.object.key}.${f.key}`));
      if (others.length) notes.push({ path, reason: 'SHARED_CODES', detail: others.join(',') });
      return;
    }
    if (c.op === 'hide') {
      if (now.required) return refuse(path, 'REQUIRED_HIDE', key);
      const blocking = uses.get(key) ?? [];
      if (blocking.length) { blocking.forEach(site => refuse(path, 'IN_USE', site)); return; }
      def.deprecated = { since: today };
      return fromLayout(key);
    }
    if (c.op === 'type') {
      // F10-3: text to enum only. The column stays a text column; field-admin.ts checks the stored values against the codes.
      const group = typeof c.group === 'string' ? c.group : `${objectKey}_${key}`;
      if (now.type !== 'text' || c.to !== 'enum' || (c.group !== undefined) === (c.options !== undefined)) return refuse(path, 'TYPE_CHANGE', key);
      if (c.group !== undefined && !groups.has(group)) return refuse(`${path}/group`, 'TYPE_CHANGE', group);
      if (c.options !== undefined) {
        if (groups.has(group)) return refuse(`${path}/options`, 'KEY_TAKEN', group);
        const options = optionsOf(c.options, `${path}/options`, refuse);
        if (!options) return;
        writeOptions(group, key, options);
      }
      def.type = 'enum'; def.enumCodeGroup = group;
      delete def.maxLength; delete def.format;
      typeChanges.push({ key, group });
      return;
    }
    if (c.op === 'companies') {
      const companies = companiesOf(c.companyCodes);
      if (!companies) return refuse(`${path}/companyCodes`, 'COMPANIES', key);
      if (companies.length) def.companyCodes = companies; else delete def.companyCodes;
      return;
    }
    if (c.op === 'check') {
      // F10-1: a format or range checks new saves only; values already stored stay as they are.
      const check = checkOf(now.type, c, path, refuse, { min: now.min, max: now.max });
      if (!check) return;
      for (const name of ['format', 'min', 'max'] as const) {
        if (check[name] === undefined) continue;
        if (check[name] === null) delete def[name]; else def[name] = check[name];
      }
      return;
    }
    if (!now.deprecated) return refuse(path, 'NOT_HIDDEN', key);
    delete def.deprecated;
  });
  if (refusals.length) return { files: [...files], refusals, notes, typeChanges };
  let out = set.result();
  for (const [k, entry] of screens) {
    if (canonicalJson(entry) === canonicalJson(ob.screens.find(x => x.screen.screenKey === k))) continue;
    out = [...out.filter(f => !isScreenFile(f.path, objectKey, k)), ...screenEntryFiles(objectKey, entry)];
  }
  // The fields too, when a change made their file pass the limits: written again as one file or chunks.
  if (fieldFiles.some(p => out.some(f => f.path === p && !fitsLimits(f.content)))) {
    const all = fieldFiles.flatMap(p => JSON.parse(out.find(f => f.path === p)!.content).fields);
    out = [...out.filter(f => !fieldFiles.includes(f.path)), ...fieldEntryFiles(dir, all)];
  }
  return { files: out, refusals, notes, typeChanges };
}
