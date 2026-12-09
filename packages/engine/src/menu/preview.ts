// "See as this role" (F12-4): the menu and the object access one role gets in one company, read only. Pure. Nobody signs in
// as anybody: the grants come from the published profiles for that role alone.
import type { RuntimeModel } from '../model';
import { canObject } from '../security/permissions';
import type { ObjectAction } from '../security/permissions';
import { grantsFromMetadata } from '../security/from-metadata';
import { buildMenu, objectOffForCompany } from './build';
import type { BuiltMenu } from './build';

export interface ObjectAccessRow { object: string; label: string; companyOff: boolean; read: boolean; create: boolean; edit: boolean; delete: boolean }
export interface MenuPreview { role: string; companyCode: string; menu?: BuiltMenu; objects: ObjectAccessRow[] }
const ACTIONS: ObjectAction[] = ['read', 'create', 'edit', 'delete'];

/** The roles the published profiles name, sorted. */
export const profileRoles = (model: RuntimeModel): string[] => [...new Set((model.bundle.profiles ?? []).flatMap(p => p.roles))].sort();

export function menuPreview(model: RuntimeModel, role: string, companyCode: string, locale: string): MenuPreview {
  const grants = grantsFromMetadata(model.bundle, [role]);
  const objects = model.objectKeys().map(key => {
    const ob = model.object(key)!;
    const label = model.term(ob.object.labelKey, locale) ?? key;
    const allowed = Object.fromEntries(ACTIONS.map(a => [a, grants ? canObject(grants, key, a) : true])) as Record<ObjectAction, boolean>;
    return { object: key, label, companyOff: objectOffForCompany(model, key, companyCode), ...allowed };
  });
  const menu = buildMenu(model, { companyCode, ...(grants ? { grants } : {}) }, locale);
  return { role, companyCode, ...(menu ? { menu } : {}), objects };
}
