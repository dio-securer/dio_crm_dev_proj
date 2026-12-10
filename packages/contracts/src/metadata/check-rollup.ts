// F16-3: totals over child records (rollup). A rollup field is a number field of the parent that the engine works out from
// the child rows pointing at it through a reference field (`via`): the sum of a number field, or a count. One level only:
// a rollup never sums another rollup. Nobody writes it; the engine keeps it in step with every child write.
import { Context, at, useField } from './context';
import { DETAILS } from './messages';
import type { FieldDef, ObjectBundle } from './schemas';
import { FORMULA_TYPES } from './schemas';

export function checkRollups(ctx: Context, ob: ObjectBundle, base: string) {
  ob.object.fields.forEach((f, i) => {
    const r = f.rollup;
    if (!r) return;
    const path = `${base}/object/fields${at(f.key, i)}/rollup`;
    const bad = (detail: string) => ctx.add('C12_ROLLUP', path, { name: f.key, detail });
    if (!FORMULA_TYPES.includes(f.type) || f.required || f.formula) return bad(DETAILS.rollupType);
    const child = ctx.objects.get(r.object);
    const via = child ? useField(ctx, r.object, r.via, `${path}/via`) : undefined;
    const viaDef = child?.object.fields.find(x => x.key === r.via);
    if (!child || via !== 'reference' || viaDef?.referenceObject !== ob.object.key || viaDef.deprecated) return bad(DETAILS.rollupObject);
    if (r.op === 'count') { if (r.field !== undefined) bad(DETAILS.rollupField); return; }
    const summed: FieldDef | undefined = r.field ? child.object.fields.find(x => x.key === r.field) : undefined;
    if (r.field) useField(ctx, r.object, r.field, `${path}/field`);
    if (!summed || summed.deprecated || summed.rollup || !FORMULA_TYPES.includes(summed.type)) bad(DETAILS.rollupField);
  });
}
