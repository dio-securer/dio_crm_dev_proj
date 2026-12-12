// Links between fields: linked choices (F10-2), code groups below other groups (parentGroup / parent) and enum fields below
// other fields (dependsOn); the field groups that make two records look like the same one (duplicateKeys, F10-5); and the
// fields shown with each workflow state (stateDetails, F10-4).
import { Context, at, checkLabel, fieldIndex, useField } from './context';
import { DETAILS } from './messages';
import type { FieldDef, Formula, ObjectBundle } from './schemas';
import { FORMULA_TYPES } from './schemas';
import { checkRollups } from './check-rollup';
import { checkLines } from './check-lines';
import { checkUniqueKeys } from './check-f17';
import { checkLookups } from './check-lookup';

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

/** Each field of a duplicate key is a field of the object (R02 otherwise); it counts as used, so it cannot be hidden. */
export function checkDuplicateKeys(ctx: Context, ob: ObjectBundle, base: string) {
  (ob.object.duplicateKeys ?? []).forEach((group, i) => group.forEach((name, j) => useField(ctx, ob.object.key, name, `${base}/object/duplicateKeys[#${i}][#${j}]`)));
}

/** W10 (F10-4): each state's key fields and guide: a state of the workflow, listed once, with fields of the object, each once. */
export function checkStateDetails(ctx: Context, ob: ObjectBundle, base: string) {
  const wf = ob.workflow;
  if (!wf) return;
  const states = new Set(wf.states), seen = new Set<string>(), fields = fieldIndex(ob);
  (wf.stateDetails ?? []).forEach((d, i) => {
    const p = `${base}/workflow/stateDetails${at(d.state, i)}`, bad = (path: string, detail: string) => ctx.add('W10_STATE_DETAIL', path, { state: d.state, detail });
    if (!states.has(d.state)) bad(`${p}/state`, DETAILS.stateUnknown);
    if (seen.has(d.state)) bad(`${p}/state`, DETAILS.stateTwice);
    seen.add(d.state);
    const keys = new Set<string>();
    d.keyFields.forEach((name, j) => {
      const path = `${p}/keyFields[#${j}]`, found = fields.get(name);
      if (!found) return bad(path, DETAILS.keyFieldUnknown);
      if (keys.has(found.key)) bad(path, DETAILS.keyFieldTwice);
      keys.add(found.key);
      useField(ctx, ob.object.key, name, path);
    });
    checkLabel(ctx, d.guideKey, `${p}/guideKey`);
  });
}

/** F11-2: the title field is a text field of the object (R02 when unknown, R12 when not text). */
export function checkTitleField(ctx: Context, ob: ObjectBundle, base: string) {
  const name = ob.object.titleField;
  if (name === undefined) return;
  const type = useField(ctx, ob.object.key, name, `${base}/object/titleField`);
  if (type && type !== 'text') ctx.add('R12_TITLE_FIELD_TYPE', `${base}/object/titleField`, { field: name, type });
}

/** The checks of this file that look at one object. */
export function checkObjectLinks(ctx: Context, ob: ObjectBundle, base: string) {
  checkDuplicateKeys(ctx, ob, base);
  checkTitleField(ctx, ob, base);
  checkStateDetails(ctx, ob, base);
  checkFormulas(ctx, ob, base);
  checkRollups(ctx, ob, base);
  checkLines(ctx, ob, base);
  checkLookups(ctx, ob, base);
  checkUniqueKeys(ctx, ob, base);
}

/** The fields a formula reads, in order of appearance. */
export function formulaFields(f: Formula, out: string[] = []): string[] {
  if ('field' in f) out.push(f.field);
  else if ('args' in f) f.args.forEach(a => formulaFields(a, out));
  else if ('arg' in f) formulaFields(f.arg, out);
  return out;
}

/** REQ-6: a formula sits on a number field, reads live number fields of the same object, and no chain of formulas loops. */
export function checkFormulas(ctx: Context, ob: ObjectBundle, base: string) {
  const byKey = new Map(ob.object.fields.map(f => [f.key, f]));
  const bad = (f: FieldDef, i: number, detail: string) => ctx.add('C11_FORMULA', `${base}/object/fields${at(f.key, i)}/formula`, { name: f.key, detail });
  ob.object.fields.forEach((f, i) => {
    if (!f.formula) return;
    if (!FORMULA_TYPES.includes(f.type)) return bad(f, i, DETAILS.formulaType);
    if (f.required) return bad(f, i, DETAILS.formulaRequired);
    for (const name of formulaFields(f.formula)) {
      const used = byKey.get(name);
      if (!used || used.deprecated || !FORMULA_TYPES.includes(used.type)) return bad(f, i, DETAILS.formulaField);
    }
    // Follow formulas through the fields they read: reaching this field again is a loop.
    const seen = new Set<string>(), todo = formulaFields(f.formula);
    while (todo.length) {
      const name = todo.pop()!;
      if (name === f.key) return bad(f, i, DETAILS.formulaLoop);
      if (seen.has(name)) continue;
      seen.add(name);
      const next = byKey.get(name)?.formula;
      if (next) todo.push(...formulaFields(next));
    }
  });
}
