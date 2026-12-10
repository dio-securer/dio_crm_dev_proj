// Cross-reference checks of an object's row access rules (access.json, F2-2; `subtree` F2-7).
import { Context, checkPermission, fieldIndex, useField } from './context';
import { ACCESS_FIELD_TYPES, ObjectBundle } from './schemas';

export function checkAccess(ctx: Context, ob: ObjectBundle, base: string): void {
  checkFiles(ctx, ob, base);
  const access = ob.access;
  if (!access) return;
  const entity = ob.object.key, p = `${base}/access`;
  if (access.entity !== entity) ctx.add('R01_UNKNOWN_ENTITY', `${p}/entity`, { entity: access.entity });
  if (access.rules.length > 1 && access.rules.some(r => r.kind === 'none')) ctx.add('R11_ACCESS_NONE_MIXED', `${p}/rules`);
  access.rules.forEach((rule, i) => {
    const rp = `${p}/rules[#${i}]`;
    if (rule.kind === 'none') return;
    if (rule.permission !== undefined) checkPermission(ctx, rule.permission, `${rp}/permission`);
    if (rule.kind === 'all' && rule.where) checkWhere(ctx, ob, rule.where, `${rp}/where`);
    const prop = rule.kind === 'unit' ? 'unitField' : rule.kind === 'all' ? undefined : 'ownerField';
    if (!prop) return;
    const name = (rule as unknown as Record<string, string>)[prop];
    const type = useField(ctx, entity, name, `${rp}/${prop}`);
    if (type && !ACCESS_FIELD_TYPES.includes(type)) ctx.add('R11_ACCESS_FIELD_TYPE', `${rp}/${prop}`, { field: name, type });
  });
}

/** F15-3: `where` reads one enum field of the object; every value is a code of that field's code group. */
function checkWhere(ctx: Context, ob: ObjectBundle, where: { field: string; values: string[] }, p: string, code: 'R11_ACCESS_WHERE' | 'R11_FILES' = 'R11_ACCESS_WHERE'): void {
  const type = useField(ctx, ob.object.key, where.field, `${p}/field`);
  if (type === undefined) return;
  const def = fieldIndex(ob).get(where.field)?.def;
  if (type !== 'enum' || !def?.enumCodeGroup) { ctx.add(code, `${p}/field`, { field: where.field, value: '' }); return; }
  const codes = codesOf(ctx, def.enumCodeGroup);
  where.values.forEach((v, i) => { if (!codes?.has(v)) ctx.add(code, `${p}/values[#${i}]`, { field: where.field, value: v }); });
  if (new Set(where.values).size !== where.values.length) ctx.add(code, `${p}/values`, { field: where.field, value: 'duplicate' });
}
const codesOf = (ctx: Context, group: string) => {
  const g = (ctx.bundle.codes?.groups ?? []).find(x => x.key === group);
  return g ? new Set(g.values.map(v => v.code)) : undefined;
};

/** F15-4: `files.kinds` names a code group; `shareOffWhen` reads an enum field like `where`; both only with files on. */
function checkFiles(ctx: Context, ob: ObjectBundle, base: string): void {
  const files = ob.object.files, p = `${base}/object/files`;
  if (!files) return;
  if (files.kinds !== undefined && !codesOf(ctx, files.kinds)) ctx.add('R11_FILES', `${p}/kinds`, { field: 'kinds', value: files.kinds });
  if (files.shareOffWhen) checkWhere(ctx, ob, files.shareOffWhen, `${p}/shareOffWhen`, 'R11_FILES');
}
