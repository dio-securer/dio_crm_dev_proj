// diffBundles: the backward-compatibility check of ADR 0004 between a base bundle and a head bundle. Pure.
import { canonicalJson } from './canonical';
import { Issue, issue, sortIssues } from './issues';
import { FieldDef, MetadataBundle, ObjectBundle } from './schemas';
import { analyzeBundle } from './validate';
import { KIND_LABELS } from './messages';
import { baseFieldOf, continuedField, diffAccess } from './diff-access';
import { diffSecurity } from './diff-security';

/**
 * Type changes that keep every stored value valid and every reader working:
 * - integer -> decimal : every integer is a decimal; comparisons and sorting keep their meaning.
 * - date -> datetime   : a date is the start of that day; date filters still compare correctly.
 * Anything else (for example text -> enum, decimal -> integer) can lose or reject stored values, so it is an error.
 */
// text > enum (F10-3): codes are text in the same column, so nothing stored breaks; a stored value that is not a code stays as
// it is and is shown as written. The field editor refuses the change while such values exist (TYPE_CHANGE_DATA).
export const SAFE_TYPE_WIDENINGS: readonly (readonly [string, string])[] = [['integer', 'decimal'], ['date', 'datetime'], ['text', 'enum']];
const safe = (from: string, to: string) => SAFE_TYPE_WIDENINGS.some(([a, b]) => a === from && b === to);

function diffFields(base: ObjectBundle, head: ObjectBundle, path: string, out: Issue[]) {
  const baseKeys = new Set(base.object.fields.map(f => f.key));
  const added = head.object.fields.filter(f => !baseKeys.has(f.key));
  // A head field whose names mean two base fields would merge their columns: an error of its own, and it continues neither.
  head.object.fields.forEach(f => {
    if (baseFieldOf(base, f).merged) out.push(issue('D06_ALIAS_MERGES_FIELDS', `${path}/object/fields[${f.key}]/aliases`, { key: f.key }));
  });
  base.object.fields.forEach(f => {
    const p = `${path}/object/fields[${f.key}]`;
    // A rename is followed only as the storage follows it (continuedField). A field that kept its key is compared as itself.
    const now: FieldDef | undefined = continuedField(base, head, f.key) ?? head.object.fields.find(x => x.key === f.key);
    if (now) { if (now.type !== f.type && !safe(f.type, now.type)) out.push(issue('D03_TYPE_CHANGED', `${p}/type`, { key: f.key, from: f.type, to: now.type })); return; }
    if (f.deprecated) return;
    const guess = added.find(a => a.type === f.type && !a.aliases.includes(f.key));
    out.push(guess ? issue('D02_RENAMED_WITHOUT_ALIAS', p, { kind: KIND_LABELS.field, key: f.key, to: guess.key }) : issue('D01_REMOVED_WITHOUT_DEPRECATION', p, { kind: KIND_LABELS.field, key: f.key }));
  });
}

function diffKeyed(baseKeys: string[], headKeys: string[], label: string, isDeprecated: (key: string) => boolean, path: (key: string) => string, out: Issue[]) {
  const now = new Set(headKeys);
  for (const key of baseKeys) if (!now.has(key) && !isDeprecated(key)) out.push(issue('D01_REMOVED_WITHOUT_DEPRECATION', path(key), { kind: label, key }));
}

/**
 * D09 (F5-1, owner decision 3): an action that had an approval policy in the base no longer has it, or the policy's condition
 * or its route changed (another route key, steps removed or changed). Any of these may let the action pass with less approval,
 * so it is a widening (like D05, D07, D08). Adding a policy, or an action to a policy, is fine.
 */
function diffApproval(base: ObjectBundle, head: ObjectBundle, path: string, out: Issue[]) {
  const entity = head.object.key;
  const routeOf = (ob: ObjectBundle, key: string) => canonicalJson(ob.approval?.routes.find(r => r.key === key) ?? null);
  for (const p of base.approval?.policies ?? []) {
    const now = head.approval?.policies.find(x => x.id === p.id);
    const same = !!now && canonicalJson(now.condition) === canonicalJson(p.condition) && now.routeKey === p.routeKey
      && routeOf(head, now.routeKey) === routeOf(base, p.routeKey);
    for (const action of p.actionKeys) {
      if (same && now!.actionKeys.includes(action)) continue;
      const params = { entity, action, policy: p.id };
      out.push(issue('D09_APPROVAL_REMOVED', `${path}/approval/policies[${p.id}]`, params, params));
    }
  }
}

function diffObjects(base: MetadataBundle, head: MetadataBundle, out: Issue[]) {
  const headKeys = new Set(head.objects.map(o => o.object.key)), baseKeys = new Set(base.objects.map(o => o.object.key));
  const added = head.objects.filter(o => !baseKeys.has(o.object.key));
  const recorded = (kind: string, entity: string | undefined, key: string) => base.deprecations.some(d => d.kind === kind && (d.entity ?? '') === (entity ?? '') && d.key === key);
  for (const ob of base.objects) {
    const key = ob.object.key, p = `objects[${key}]`;
    const now = headKeys.has(key) ? head.objects.find(o => o.object.key === key) : head.objects.find(o => o.object.aliases.includes(key));
    if (!now) {
      if (ob.object.deprecated) continue;
      out.push(added.length ? issue('D02_RENAMED_WITHOUT_ALIAS', p, { kind: KIND_LABELS.object, key, to: added[0].object.key }) : issue('D01_REMOVED_WITHOUT_DEPRECATION', p, { kind: KIND_LABELS.object, key }));
      continue;
    }
    diffFields(ob, now, p, out);
    diffAccess(ob, now, p, out);
    diffApproval(ob, now, p, out);
    diffKeyed((ob.listViews?.views ?? []).map(v => v.key), (now.listViews?.views ?? []).map(v => v.key), KIND_LABELS.listView, k => recorded('LIST_VIEW', key, k), k => `${p}/listViews/views[${k}]`, out);
    diffKeyed((ob.actions?.actions ?? []).map(a => a.key), (now.actions?.actions ?? []).map(a => a.key), KIND_LABELS.action, k => recorded('ACTION', key, k), k => `${p}/actions/actions[${k}]`, out);
  }
  diffKeyed((base.menu?.nodes ?? []).map(n => n.id), (head.menu?.nodes ?? []).map(n => n.id), KIND_LABELS.menu, k => recorded('MENU', undefined, k), k => `menu/nodes[${k}]`, out);
}

/**
 * Errors for changes that break existing data or references (D01-D03) or widen row access (D05), security settings (D07 org chart, D08 grants) or remove approval (D09), warnings for new uses of deprecated
 * fields (D04). Additions are always fine. Both inputs are parsed first; a bundle that does not parse gives M01.
 */
export function diffBundles(baseInput: unknown, headInput: unknown): Issue[] {
  const base = analyzeBundle(baseInput), head = analyzeBundle(headInput);
  const broken = [...base.issues.filter(i => i.code === 'M01_SCHEMA_INVALID').map(i => ({ ...i, path: `base:${i.path}` })),
    ...head.issues.filter(i => i.code === 'M01_SCHEMA_INVALID').map(i => ({ ...i, path: `head:${i.path}` }))];
  if (!base.bundle || !head.bundle) return sortIssues(broken);
  const out: Issue[] = [];
  diffObjects(base.bundle, head.bundle, out);
  diffSecurity(base.bundle, head.bundle, out);
  const before = new Set(base.uses.map(u => `${u.entity}\u0000${u.field}\u0000${u.site}`));
  const deprecated = new Set(head.bundle.objects.flatMap(o => o.object.fields.filter(f => f.deprecated).map(f => `${o.object.key}\u0000${f.key}`)));
  for (const u of head.uses) {
    if (deprecated.has(`${u.entity}\u0000${u.field}`) && !before.has(`${u.entity}\u0000${u.field}\u0000${u.site}`)) out.push(issue('D04_DEPRECATED_NEW_USE', u.site, { field: u.field }));
  }
  return sortIssues(out);
}
