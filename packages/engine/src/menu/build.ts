// The menu a person sees (F12-2, docs/framework/design/F12-design.md §2): the published menu narrowed by company, feature,
// permission and object read access, labelled in the asked locale. Pure. Hiding a menu is not access control: the record
// API checks the same object access itself; this only decides what the shell draws.
import { REQUIRED_LOCALES, featureOnFor, menuForCompany } from '@dio-crm/contracts/metadata';
import type { MenuNode } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from '../model';
import { canAction, canObject } from '../security/permissions';
import type { PermissionGrants } from '../security/permissions';

export const ENGINE_OBJECT_BASE = '/engine';

export interface MenuViewer {
  /** The viewer's company code (crm_company.company_code); undefined: only menus open to every company. */
  companyCode?: string;
  /** Grants from the published profiles; undefined when the settings have no profiles (nothing narrowed, as the API). */
  grants?: PermissionGrants;
  /** Permissions of the sign-in token (admin catalog keys such as config.edit). */
  permissions?: readonly string[];
}
export interface MenuItem { id: string; label: string; icon?: string; to?: string; object?: string; mobile?: number; children: MenuItem[] }
export interface BuiltMenu {
  /** The visible tree; a group is kept only with a visible item under it. */
  tree: MenuItem[];
  /** The mobile bottom bar, by slot; a hidden slot pulls the next one up. */
  mobile: MenuItem[];
  /** The visible items that are not in the bottom bar, in tree order (the "more" drawer). */
  more: MenuItem[];
}

const labelOf = (model: RuntimeModel, node: MenuNode, locale: string) =>
  model.term(node.labelKey, locale) ?? REQUIRED_LOCALES.map(l => model.term(node.labelKey, l)).find(Boolean) ?? node.id;

function featureOn(model: RuntimeModel, key: string | undefined, companyCode: string | undefined): boolean {
  return key === undefined || featureOnFor(model.bundle.features, key, companyCode);
}

/** May this viewer see this node itself (its children aside)? */
export function nodeVisible(model: RuntimeModel, node: MenuNode, viewer: MenuViewer): boolean {
  if (!node.active || !menuForCompany(node, viewer.companyCode) || !featureOn(model, node.featureKey, viewer.companyCode)) return false;
  if (node.permission !== undefined && !(viewer.permissions ?? []).includes(node.permission) && viewer.grants && !canAction(viewer.grants, node.permission)) return false;
  if (node.object !== undefined && viewer.grants && !canObject(viewer.grants, node.object, 'read')) return false;
  return true;
}

/** The menu for one viewer, or undefined when the published settings have no menu (the shell keeps its own then). */
export function buildMenu(model: RuntimeModel, viewer: MenuViewer, locale: string): BuiltMenu | undefined {
  const nodes = model.bundle.menu?.nodes;
  if (!nodes) return undefined;
  const byParent = new Map<string | null, MenuNode[]>();
  for (const n of nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const walk = (parent: string | null, depth: number): MenuItem[] => {
    if (depth > 3) return [];
    const kids = [...(byParent.get(parent) ?? [])].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return kids.flatMap(n => {
      if (!nodeVisible(model, n, viewer)) return [];
      const children = walk(n.id, depth + 1);
      const to = n.object !== undefined ? `${ENGINE_OBJECT_BASE}/${n.object}` : n.route;
      if (to === undefined && children.length === 0) return [];
      return [{ id: n.id, label: labelOf(model, n, locale), ...(n.icon ? { icon: n.icon } : {}), ...(to ? { to } : {}), ...(n.object ? { object: n.object } : {}), ...(n.mobile ? { mobile: n.mobile } : {}), children }];
    });
  };
  const tree = walk(null, 1);
  const leaves: MenuItem[] = [];
  const collect = (items: MenuItem[]) => items.forEach(i => { if (i.to) leaves.push(i); collect(i.children); });
  collect(tree);
  const mobile = leaves.filter(i => i.mobile !== undefined).sort((a, b) => a.mobile! - b.mobile!);
  return { tree, mobile, more: leaves.filter(i => i.mobile === undefined) };
}

/**
 * Is the object turned off for this company by the menu? Only when the menu names the object and every node naming it
 * leaves the company out. An object the menu does not name is not narrowed here (its access is the permission check).
 */
export function objectOffForCompany(model: RuntimeModel, objectKey: string, companyCode: string | undefined): boolean {
  const naming = (model.bundle.menu?.nodes ?? []).filter(n => n.object === objectKey);
  return naming.length > 0 && naming.every(n => !menuForCompany(n, companyCode));
}
