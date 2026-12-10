// A new engine object's metadata set (F14-1, docs/framework/design/F14-definition.md). Pure: files in, files out, every
// refusal listed; nothing is written when one is refused. The caller then runs the load checks (loadRuntimeModel) and, in a
// PR, the comparison with the base (a grant is a D08 widening a person declares). More fields come later through the field
// editor or `pnpm crm add-field`; a parent link only here, since those cannot add a reference field.
import { MENU_ICONS, REQUIRED_LOCALES, canonicalJson, permissionSetFiles } from '@dio-crm/contracts/metadata';
import type { MetadataBundle, MetadataFile } from '@dio-crm/contracts/metadata';
import { labelsOf } from './field-edit-input';
import type { Labels } from './field-edit-input';

export type NewObjectRefusalReason = 'SCHEMA' | 'LABEL' | 'KEY_TAKEN' | 'RESERVED' | 'NOT_FOUND';
export interface NewObjectRefusal { path: string; reason: NewObjectRefusalReason; detail?: string }
export type GrantLevel = 'read' | 'edit' | 'all';
export interface NewObjectInput {
  key: string; labels: Labels; plural?: Labels; parent?: string;
  menu?: { parentId: string; icon?: string };
  grants?: { set: string; level: GrantLevel }[];
  files?: boolean;
}
export interface NewObjectResult { files: MetadataFile[]; refusals: NewObjectRefusal[] }

/** Object keys: lower_snake_case, 2 to 40 characters (the CLI's NAME_PATTERN). */
export const OBJECT_KEY = /^[a-z][a-z0-9_]{1,39}$/;
export const NAME_MAX = 200;
const GRANT_LEVELS: readonly GrantLevel[] = ['read', 'edit', 'all'];
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const SECTION = 'info', TAB = 'basic';
function screenOf(key: string, screenKey: string, fields: { key: string; required: boolean }[]) {
  return {
    fields: { entity: key, extensionDefinitions: [], fields: fields.map((f, order) => ({ key: f.key, labelKey: `${key}.field.${f.key}`, order, readOnly: false, required: f.required, sectionId: SECTION, visible: true })) },
    screen: { entity: key, screenKey, sections: [{ columns: 2, id: SECTION, order: 0, tabId: TAB, titleKey: `${key}.section.${SECTION}` }], tabs: [{ id: TAB, labelKey: `${key}.tab.${TAB}`, order: 0 }] },
  };
}
const field = (objectKey: string, key: string, type: string, more: Json = {}) =>
  ({ aliases: [], key, labelKey: `${objectKey}.field.${key}`, required: false, system: false, type, ...more });

/** The terms of the new object, per locale, from its labels and the parent's label. */
function termsOf(input: NewObjectInput, labels: Labels, plural: Labels, parentLabel: (l: string) => string | undefined, names: Record<string, Labels>) {
  const out: Record<string, Record<string, string>> = {};
  const k = input.key;
  for (const l of REQUIRED_LOCALES) {
    out[l] = {
      [`${k}.label`]: labels[l], [`${k}.plural`]: plural[l], [`${k}.field.name`]: names.name[l], [`${k}.field.owner_name`]: names.owner[l],
      [`${k}.section.${SECTION}`]: names.section[l], [`${k}.tab.${TAB}`]: names.tab[l], [`${k}.view.all`]: plural[l],
      ...(input.parent ? { [`${k}.field.${input.parent}`]: parentLabel(l) ?? input.parent } : {}),
    };
  }
  return out;
}

/** Fixed texts of every new object's first fields, taken from the engine terms so no language is written in code. */
const ENGINE_NAMES = { name: 'engine.newObject.name', owner: 'engine.newObject.owner', section: 'engine.newObject.section', tab: 'engine.newObject.tab' } as const;

export function applyNewObject(files: readonly MetadataFile[], bundle: MetadataBundle, input: NewObjectInput): NewObjectResult {
  const refusals: NewObjectRefusal[] = [];
  const refuse = (path: string, reason: NewObjectRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  const unchanged = (): NewObjectResult => ({ files: [...files], refusals });
  const key = typeof input?.key === 'string' ? input.key : '';
  if (!OBJECT_KEY.test(key)) { refuse('key', 'SCHEMA', key || undefined); return unchanged(); }
  const labels = labelsOf(input.labels), plural = input.plural === undefined ? labels : labelsOf(input.plural);
  if (!labels) refuse('labels', 'LABEL');
  if (!plural) refuse('plural', 'LABEL');
  const taken = new Set(bundle.objects.flatMap(o => [o.object.key, ...o.object.aliases]));
  if (taken.has(key)) refuse('key', 'KEY_TAKEN', key);
  const has = (p: string) => files.some(f => f.path === p);
  if (!taken.has(key) && (REQUIRED_LOCALES.some(l => has(`metadata/terms/${l}/${key}.json`)) || files.some(f => f.path.startsWith(`metadata/objects/${key}/`)))) refuse('key', 'RESERVED', key);
  const parent = input.parent === undefined ? undefined : bundle.objects.find(o => o.object.key === input.parent);
  if (input.parent !== undefined && !parent) refuse('parent', 'NOT_FOUND', String(input.parent));
  const nodes = bundle.menu?.nodes ?? [];
  if (input.menu) {
    if (!nodes.some(n => n.id === input.menu!.parentId && !n.object && !n.route)) refuse('menu/parentId', 'NOT_FOUND', String(input.menu.parentId));
    if (input.menu.icon !== undefined && !(MENU_ICONS as readonly string[]).includes(input.menu.icon)) refuse('menu/icon', 'NOT_FOUND', String(input.menu.icon));
    if (nodes.some(n => n.id === key)) refuse('menu', 'KEY_TAKEN', key);
  }
  for (const [i, g] of (input.grants ?? []).entries()) {
    if (!bundle.permissionSets.some(s => s.key === g?.set)) refuse(`grants[#${i}]/set`, 'NOT_FOUND', String(g?.set));
    else if (!GRANT_LEVELS.includes(g.level)) refuse(`grants[#${i}]/level`, 'SCHEMA', String(g.level));
  }
  if (refusals.length || !labels || !plural) return unchanged();

  const parsed = new Map<string, Json>(), read = (p: string) => { const f = files.find(x => x.path === p); return f ? JSON.parse(f.content) : undefined; };
  const engineTerm = (l: string, k: string) => read(`metadata/terms/${l}/engine.json`)?.[k] ?? k;
  const names = Object.fromEntries(Object.entries(ENGINE_NAMES).map(([n, k]) => [n, Object.fromEntries(REQUIRED_LOCALES.map(l => [l, engineTerm(l, k)]))])) as Record<string, Labels>;
  const parentLabel = (l: string) => parent ? read(`metadata/terms/${l}/${parent.object.key}.json`)?.[parent.object.labelKey] : undefined;
  const dir = `metadata/objects/${key}`;
  const fields = [field(key, 'name', 'text', { maxLength: NAME_MAX, required: true }), field(key, 'owner_name', 'text', { format: 'user' }),
    ...(parent ? [field(key, parent.object.key, 'reference', { referenceObject: parent.object.key, required: true })] : [])];
  const onScreen = fields.map(f => ({ key: f.key, required: f.required }));
  parsed.set(`${dir}/object.json`, { aliases: [], key, labelKey: `${key}.label`, pluralLabelKey: `${key}.plural`, titleField: 'name', ...(input.files ? { files: { enabled: true } } : {}) });
  parsed.set(`${dir}/fields.json`, { fields });
  parsed.set(`${dir}/screens/create.json`, screenOf(key, 'create', onScreen));
  parsed.set(`${dir}/screens/detail.json`, screenOf(key, 'detail', onScreen));
  parsed.set(`${dir}/list-views.json`, { entity: key, views: [{ columns: fields.map(f => f.key), filter: { arg: { field: 'name', op: 'isEmpty' }, op: 'not' }, key: 'all', labelKey: `${key}.view.all`, pageSize: 25, shared: true, sort: [{ direction: 'ASC', field: 'name' }] }] });
  parsed.set(`${dir}/access.json`, { entity: key, rules: ['own', 'members', 'subtree'].map(kind => ({ kind, ownerField: 'owner_name' })) });
  const terms = termsOf(input, labels, plural, parentLabel, names);
  for (const l of REQUIRED_LOCALES) parsed.set(`metadata/terms/${l}/${key}.json`, terms[l]);
  if (input.menu) {
    const menu = read('metadata/menu.json');
    const order = Math.max(0, ...menu.nodes.filter((n: Json) => n.parentId === input.menu!.parentId).map((n: Json) => n.order ?? 0)) + 10;
    menu.nodes.push({ active: true, ...(input.menu.icon ? { icon: input.menu.icon } : {}), id: key, labelKey: `menu.${key}`, object: key, order, parentId: input.menu.parentId });
    parsed.set('metadata/menu.json', menu);
    for (const l of REQUIRED_LOCALES) parsed.set(`metadata/terms/${l}/menu.json`, { ...read(`metadata/terms/${l}/menu.json`), [`menu.${key}`]: plural[l] });
  }
  // F15-1: the sets are one file or chunks (security/permission-sets/NN.json); they are written back the way that fits.
  const SETS = 'metadata/security/permission-sets', isSets = (p: string) => p === `${SETS}.json` || (p.startsWith(`${SETS}/`) && p.endsWith('.json'));
  let setFiles: MetadataFile[] | undefined;
  if (input.grants?.length) {
    const items: Json[] = files.filter(f => isSets(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1)).flatMap(f => JSON.parse(f.content).items);
    for (const g of input.grants) {
      const set = items.find((s: Json) => s.key === g.set);
      const write = g.level !== 'read';
      set.objects[key] = { create: write, delete: g.level === 'all', edit: write, read: true };
      set.fields[key] = { '*': { edit: write, read: true } };
    }
    setFiles = permissionSetFiles(items);
  }
  const out = files.filter(f => !parsed.has(f.path) && !(setFiles && isSets(f.path))).map(f => ({ path: f.path, content: f.content }));
  for (const [path, value] of parsed) out.push({ path, content: canonicalJson(value) });
  for (const f of setFiles ?? []) out.push(f);
  return { files: out, refusals };
}
