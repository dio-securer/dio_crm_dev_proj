// Linked choices (F10-2): code groups below other groups (parentGroup / parent) and enum fields below other fields (dependsOn).
import { Context, at } from './context';
import { DETAILS } from './messages';
import type { FieldDef } from './schemas';

type Groups = NonNullable<Context['bundle']['codes']>['groups'];

/** A group may sit below another (parentGroup); then every value names its parent code there, and the chain never loops. */
export function checkCodeParents(ctx: Context, groups: Groups) {
  const byKey = new Map(groups.map(g => [g.key, g]));
  const bad = (g: { key: string }, path: string, detail: string) => ctx.add('C10_PARENT', path, { name: g.key, detail });
  groups.forEach((g, i) => {
    const p = `codes/groups${at(g.key, i)}`;
    if (g.parentGroup === undefined) {
      g.values.forEach((v, j) => { if (v.parent !== undefined) bad(g, `${p}/values${at(v.code, j)}/parent`, DETAILS.parentWithoutGroup); });
      return;
    }
    const parent = byKey.get(g.parentGroup);
    if (!parent) return bad(g, `${p}/parentGroup`, DETAILS.parentGroupUnknown);
    const seen = new Set([g.key]);
    for (let up: typeof parent | undefined = parent; up; up = up.parentGroup === undefined ? undefined : byKey.get(up.parentGroup)) {
      if (seen.has(up.key)) return bad(g, `${p}/parentGroup`, DETAILS.parentLoop);
      seen.add(up.key);
    }
    const codes = new Set(parent.values.map(v => v.code));
    g.values.forEach((v, j) => { if (v.parent === undefined || !codes.has(v.parent)) bad(g, `${p}/values${at(v.code, j)}/parent`, DETAILS.parentMissing); });
  });
}

/** The field above is another enum of this object whose code group is the parentGroup of this field's group. */
export function checkDependsOn(ctx: Context, f: FieldDef, up: FieldDef | undefined, p: string) {
  const mine = (ctx.bundle.codes?.groups ?? []).find(g => g.key === f.enumCodeGroup);
  if (!up || up.key === f.key || up.type !== 'enum') ctx.add('C10_PARENT', `${p}/dependsOn`, { name: f.key, detail: DETAILS.dependsOnField });
  else if (!mine || mine.parentGroup === undefined || mine.parentGroup !== up.enumCodeGroup) ctx.add('C10_PARENT', `${p}/dependsOn`, { name: f.key, detail: DETAILS.dependsOnGroup });
}
