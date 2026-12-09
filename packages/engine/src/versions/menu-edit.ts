// The menu editor's change list (F12-3, docs/framework/design/F12-design.md §3). Pure: files in, files out, every refusal
// listed; the caller runs the load checks (R01, R04, R07, R13 …) and the comparison with the published version (ADR 0004).
// Nodes are never removed: a node is turned off (`active: false`). Names go to the dictionary (metadata/terms/<locale>/).
import { COMPANY_CODE, MENU_ICONS, MENU_ID, MENU_MOBILE_SLOTS, MENU_ROUTE, REQUIRED_LOCALES, canonicalJson, namespaceOf } from '@dio-crm/contracts/metadata';
import type { MetadataBundle, MetadataFile } from '@dio-crm/contracts/metadata';
import { MAX_CHANGES, isPlain, labelsOf } from './field-edit-input';
import type { FieldRefusal, FieldRefusalReason } from './field-edit-input';

export const MENU_FILE = 'metadata/menu.json';
const SET_KEYS = new Set(['op', 'id', 'labels', 'parentId', 'order', 'active', 'companyCodes', 'mobile', 'icon']);
const ADD_KEYS = new Set(['op', 'id', 'labels', 'parentId', 'order', 'object', 'route', 'icon']);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Applies `changes` to the published files:
 * - `{ op: 'set', id, labels?, parentId?, order?, active?, companyCodes? (company codes), mobile? (1-5 or null), icon? (or null) }`
 * - `{ op: 'add', id, parentId, labels, object? | route?, icon?, order? }` (neither object nor route: a group)
 */
export function applyMenuChanges(files: readonly MetadataFile[], bundle: MetadataBundle, changes: unknown): { files: MetadataFile[]; refusals: FieldRefusal[] } {
  const refusals: FieldRefusal[] = [];
  const refuse = (path: string, reason: FieldRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) { refuse('/', 'SCHEMA'); return { files: [...files], refusals }; }
  const parsed = new Map<string, Json>(), touched = new Set<string>();
  const read = (path: string): Json => {
    if (!parsed.has(path)) { const f = files.find(x => x.path === path); parsed.set(path, f ? JSON.parse(f.content) : undefined); }
    return parsed.get(path);
  };
  const menu: Json = read(MENU_FILE) ?? { nodes: [] };
  parsed.set(MENU_FILE, menu);
  const nodes: Json[] = menu.nodes;
  const objects = new Set(bundle.objects.map(o => o.object.key));
  const seen = new Set<string>();
  const label = (labelKey: string, labels: Record<string, string>) => {
    for (const l of REQUIRED_LOCALES) {
      const p = `metadata/terms/${l}/${namespaceOf(labelKey)}.json`, terms = read(p) ?? {};
      if (terms[labelKey] !== labels[l]) { terms[labelKey] = labels[l]; parsed.set(p, terms); touched.add(p); }
    }
  };
  /** Shared values of set and add; false when one was refused. */
  const common = (c: Record<string, unknown>, node: Json, path: string): boolean => {
    const before = refusals.length;
    if ('parentId' in c) {
      if (c.parentId !== null && (typeof c.parentId !== 'string' || !MENU_ID.test(c.parentId))) refuse(`${path}/parentId`, 'PLACE');
      else if (c.parentId === node.id) refuse(`${path}/parentId`, 'PLACE');
      else node.parentId = c.parentId;
    }
    if ('order' in c) { if (!isInt(c.order, -100000, 100000)) refuse(`${path}/order`, 'PLACE'); else node.order = c.order; }
    if ('icon' in c) {
      if (c.icon === null) delete node.icon;
      else if (typeof c.icon !== 'string' || !(MENU_ICONS as readonly string[]).includes(c.icon)) refuse(`${path}/icon`, 'TYPE', String(c.icon));
      else node.icon = c.icon;
    }
    if ('labels' in c) {
      const labels = labelsOf(c.labels);
      if (!labels) refuse(`${path}/labels`, 'LABEL'); else label(node.labelKey, labels);
    }
    return refusals.length === before;
  };
  changes.forEach((c, i) => {
    const path = `[#${i}]`;
    if (!isPlain(c) || (c.op !== 'set' && c.op !== 'add') || typeof c.id !== 'string') return refuse(path, 'SCHEMA');
    const keys = c.op === 'set' ? SET_KEYS : ADD_KEYS;
    if (Object.keys(c).some(k => !keys.has(k))) return refuse(path, 'SCHEMA');
    if (seen.has(c.id)) return refuse(`${path}/id`, 'TWICE', c.id);
    seen.add(c.id);
    if (c.op === 'add') {
      if (!MENU_ID.test(c.id)) return refuse(`${path}/id`, 'KEY', c.id);
      if (nodes.some(n => n.id === c.id)) return refuse(`${path}/id`, 'KEY_TAKEN', c.id);
      if (!labelsOf(c.labels)) return refuse(`${path}/labels`, 'LABEL');
      if (c.object !== undefined && c.route !== undefined) return refuse(path, 'TYPE', 'object+route');
      if (c.object !== undefined && (typeof c.object !== 'string' || !objects.has(c.object))) return refuse(`${path}/object`, 'NOT_FOUND', String(c.object));
      if (c.route !== undefined && (typeof c.route !== 'string' || !MENU_ROUTE.test(c.route))) return refuse(`${path}/route`, 'TYPE', String(c.route));
      const node: Json = { id: c.id, parentId: null, labelKey: `menu.${c.id}`, order: 0, active: true, ...(c.object ? { object: c.object } : {}), ...(c.route ? { route: c.route } : {}) };
      if (!('parentId' in c)) return refuse(`${path}/parentId`, 'PLACE');
      if (common(c, node, path)) nodes.push(node);
      return;
    }
    const node = nodes.find(n => n.id === c.id);
    if (!node) return refuse(`${path}/id`, 'NOT_FOUND', c.id);
    if ('active' in c) { if (typeof c.active !== 'boolean') return refuse(`${path}/active`, 'SCHEMA'); node.active = c.active; }
    if ('companyCodes' in c) {
      const codes = c.companyCodes;
      if (!Array.isArray(codes) || codes.length > 500 || codes.some(x => typeof x !== 'string' || !COMPANY_CODE.test(x))) return refuse(`${path}/companyCodes`, 'RANGE');
      const unique = [...new Set(codes as string[])].sort();
      if (unique.length) node.companyCodes = unique; else delete node.companyCodes;
    }
    if ('mobile' in c) {
      if (c.mobile === null) delete node.mobile;
      else if (!isInt(c.mobile, 1, MENU_MOBILE_SLOTS)) return refuse(`${path}/mobile`, 'PLACE');
      else node.mobile = c.mobile;
    }
    common(c, node, path);
  });
  touched.add(MENU_FILE);
  const out = files.filter(f => !touched.has(f.path)).map(f => ({ path: f.path, content: f.content }));
  for (const p of touched) out.push({ path: p, content: canonicalJson(parsed.get(p)) });
  return { files: out, refusals };
}
