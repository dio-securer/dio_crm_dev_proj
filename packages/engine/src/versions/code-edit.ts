// The code editor's change list (F11-4, F11 design §F11-4): per code group, its values in order with labels in every locale
// and whether each is in use. Values are never removed (a stored record may hold any code): a value is turned off instead.
// Workflow state groups (changed in the workflow editor), regions (changed by PR) and groups below another group are shown
// only. Pure: files in, files out, every refusal listed; the caller runs the load checks and the comparison (ADR 0004).
import { REQUIRED_LOCALES, canonicalJson, namespaceOf } from '@dio-crm/contracts/metadata';
import type { MetadataBundle, MetadataFile } from '@dio-crm/contracts/metadata';
import { STATE_FIELD } from '../records/workflow';
import { codePath } from './field-edit';
import { MAX_CHANGES, isPlain, optionsOf } from './field-edit-input';
import type { FieldRefusal, FieldRefusalReason } from './field-edit-input';

export type CodeLock = 'workflow' | 'region' | 'linked';
const REGION = /^region_/;

/** Why the code editor only shows a group, or undefined when it may change it. */
export function codeGroupLock(bundle: MetadataBundle, group: string): CodeLock | undefined {
  if (REGION.test(group)) return 'region';
  const groups = bundle.codes?.groups ?? [];
  if (groups.find(g => g.key === group)?.parentGroup !== undefined || groups.some(g => g.parentGroup === group)) return 'linked';
  const states = bundle.objects.filter(o => o.workflow).map(o => o.object.fields.find(f => f.key === STATE_FIELD || f.aliases.includes(STATE_FIELD))?.enumCodeGroup);
  return states.includes(group) ? 'workflow' : undefined;
}

/** The fields that use a group, as `object.field`. */
export const codeGroupUses = (bundle: MetadataBundle, group: string): string[] =>
  bundle.objects.flatMap(o => o.object.fields.filter(f => f.enumCodeGroup === group).map(f => `${o.object.key}.${f.key}`));

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Applies `changes` ([{ group, values: [{ code, labels, active }] }]) to the published files. */
export function applyCodeChanges(files: readonly MetadataFile[], bundle: MetadataBundle, changes: unknown): { files: MetadataFile[]; refusals: FieldRefusal[] } {
  const refusals: FieldRefusal[] = [];
  const refuse = (path: string, reason: FieldRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) { refuse('/', 'SCHEMA'); return { files: [...files], refusals }; }
  const parsed = new Map<string, Json>(), read = (path: string): Json => {
    if (!parsed.has(path)) { const f = files.find(x => x.path === path); parsed.set(path, f ? JSON.parse(f.content) : undefined); }
    return parsed.get(path);
  };
  const touched = new Set<string>(), seen = new Set<string>();
  changes.forEach((c, i) => {
    const path = `[#${i}]`;
    if (!isPlain(c) || typeof c.group !== 'string' || Object.keys(c).some(k => k !== 'group' && k !== 'values')) return refuse(path, 'SCHEMA');
    const group = c.group, doc = read(codePath(group));
    if (!doc || !(bundle.codes?.groups ?? []).some(g => g.key === group)) return refuse(`${path}/group`, 'NOT_FOUND', group);
    if (seen.has(group)) return refuse(`${path}/group`, 'TWICE', group);
    seen.add(group);
    const lock = codeGroupLock(bundle, group);
    if (lock) return refuse(`${path}/group`, 'CODES_READ_ONLY', `${group}:${lock}`);
    const options = optionsOf(c.values, `${path}/values`, refuse);
    if (!options) return;
    const old: Json[] = doc.values ?? [];
    const gone = old.filter(v => !options.some(o => o.code === v.code)).map(v => v.code);
    if (gone.length) return refuse(`${path}/values`, 'OPTION_REMOVED', gone.join(','));
    // A new value's label sits next to the group's other labels (same namespace and prefix).
    const sample: string = old[0]?.labelKey ?? `${namespaceOf(codeGroupUses(bundle, group)[0] ?? group)}.code.${group}.X`;
    const prefix = sample.slice(0, sample.lastIndexOf('.'));
    doc.values = options.map((o, order) => {
      const was = old.find(v => v.code === o.code), labelKey = was?.labelKey ?? `${prefix}.${o.code}`;
      for (const l of REQUIRED_LOCALES) {
        const p = `metadata/terms/${l}/${namespaceOf(labelKey)}.json`, terms = read(p) ?? {};
        if (terms[labelKey] !== o.labels[l]) { terms[labelKey] = o.labels[l]; parsed.set(p, terms); touched.add(p); }
      }
      return { ...(was ?? {}), active: o.active !== false, code: o.code, labelKey, order };
    });
    touched.add(codePath(group));
  });
  const out = files.filter(f => !touched.has(f.path)).map(f => ({ path: f.path, content: f.content }));
  for (const p of touched) out.push({ path: p, content: canonicalJson(parsed.get(p)) });
  return { files: out, refusals };
}
