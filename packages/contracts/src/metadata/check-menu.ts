// Checks of the engine menu (F12-1, docs/framework/design/F12-design.md §1): names, parents, labels, feature and permission
// keys, the object or address of a node, the mobile bottom bar slots, cycles and depth.
import { Context, at, checkLabel, checkUnique, featureKeys } from './context';
import { KIND_LABELS } from './messages';
import { permissionCatalog } from '../admin/permissions';
import { MENU_MAX_DEPTH } from './menu-schemas';

/** A menu permission is an admin catalog key (token permissions) or an engine action key of a permission set. */
function knownPermissions(ctx: Context): Set<string> {
  const keys = new Set<string>(permissionCatalog);
  for (const s of ctx.bundle.permissionSets) for (const k of Object.keys(s.actions ?? {})) keys.add(k);
  return keys;
}

export function checkMenu(ctx: Context): void {
  const nodes = ctx.bundle.menu?.nodes ?? [];
  checkUnique(ctx, nodes.map((n, i) => ({ name: n.id, path: `menu/nodes${at(n.id, i)}` })), KIND_LABELS.menu);
  const byId = new Map(nodes.map(n => [n.id, n] as const));
  const features = featureKeys(ctx), permissions = knownPermissions(ctx);
  const slots = new Map<number, string>();
  nodes.forEach((n, i) => {
    const p = `menu/nodes${at(n.id, i)}`;
    checkLabel(ctx, n.labelKey, `${p}/labelKey`);
    if (n.parentId !== null && !byId.has(n.parentId)) ctx.add('R07_UNKNOWN_MENU_PARENT', `${p}/parentId`, { parent: n.parentId });
    if (n.featureKey !== undefined && !features.has(n.featureKey)) ctx.add('R07_UNKNOWN_FEATURE', `${p}/featureKey`, { feature: n.featureKey });
    if (n.permission !== undefined && !permissions.has(n.permission)) ctx.add('R07_UNKNOWN_PERMISSION', `${p}/permission`, { permission: n.permission });
    if (n.object !== undefined && n.route !== undefined) ctx.add('R13_MENU_TARGET', p, { id: n.id });
    if (n.object !== undefined && !ctx.objects.has(n.object)) ctx.add('R01_UNKNOWN_ENTITY', `${p}/object`, { entity: n.object });
    if (n.mobile !== undefined) {
      const other = slots.get(n.mobile);
      if (other !== undefined) ctx.add('R13_MENU_MOBILE_SLOT', `${p}/mobile`, { id: n.id, other, slot: n.mobile });
      else slots.set(n.mobile, n.id);
    }
    // Walk up: a cycle never reaches the top; a chain longer than the limit is too deep.
    const seen = new Set<string>([n.id]);
    let up = n.parentId, depth = 1, cycle = false;
    while (up !== null && byId.has(up)) {
      if (seen.has(up)) { cycle = true; break; }
      seen.add(up); depth++; up = byId.get(up)!.parentId;
    }
    if (cycle) ctx.add('R13_MENU_CYCLE', `${p}/parentId`, { id: n.id });
    else if (depth > MENU_MAX_DEPTH) ctx.add('R13_MENU_DEPTH', `${p}/parentId`, { id: n.id, max: MENU_MAX_DEPTH });
  });
}
