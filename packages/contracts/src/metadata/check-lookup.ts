// F16-5: narrowing the record picker. A reference field's `referenceFilter` is a condition over the fields of the object it
// points at (checked like a list filter there); `lookupFields` are text fields of the object that the picker also searches.
import { Context, at, checkCondition, useField } from './context';
import type { ObjectBundle } from './schemas';

export function checkLookups(ctx: Context, ob: ObjectBundle, base: string) {
  ob.object.fields.forEach((f, i) => {
    if (f.referenceFilter === undefined) return;
    const path = `${base}/object/fields${at(f.key, i)}/referenceFilter`;
    if (f.type !== 'reference' || !f.referenceObject || !ctx.objects.has(f.referenceObject)) return ctx.add('C14_REFERENCE_FILTER', path, { field: f.key });
    checkCondition(ctx, f.referenceObject, f.referenceFilter, path);
  });
  (ob.object.lookupFields ?? []).forEach((name, i) => {
    const path = `${base}/object/lookupFields[#${i}]`;
    const type = useField(ctx, ob.object.key, name, path);
    if (type && type !== 'text') ctx.add('R12_TITLE_FIELD_TYPE', path, { field: name, type });
  });
}
