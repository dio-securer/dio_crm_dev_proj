// The menu of the signed-in person (F12-2, docs/framework/design/F12-design.md §2): the published menu narrowed by the
// caller's company, roles (profiles) and token permissions, in the asked locale. `menu: null` when the published settings
// have no menu: the shell keeps its own then. Hiding is not access control; the record routes check the same access.
import { buildMenu, isUiLocale, secureActor } from '@dio-crm/engine';
import type { BuiltMenu } from '@dio-crm/engine';
import { EngineApiError, type Caller, type EngineRecords } from './engine-records';

export interface MenuAnswer { locale: string; menu: BuiltMenu | null }

export async function myMenu(records: EngineRecords, caller: Caller, locale: unknown): Promise<MenuAnswer> {
  if (!isUiLocale(locale)) throw new EngineApiError(400, 'BAD_LOCALE');
  const model = await records.model();
  const actor = secureActor(caller.actor, model.bundle, caller.companyId);
  const menu = buildMenu(model, { ...(caller.companyCode ? { companyCode: caller.companyCode } : {}), permissions: actor.permissions, ...(actor.grants ? { grants: actor.grants } : {}) }, locale);
  return { locale, menu: menu ?? null };
}
