// The engine menu (F12-1, docs/framework/design/F12-design.md §1): metadata/menu.json. It replaces the admin MENU payload as the
// schema of that file (the admin MENU payload itself is not changed: the admin configuration domain still uses it). A node
// is a group (no target), an engine object (`object`, shown with read access) or a fixed address (`route`). Which company
// uses it is a value (`companyCodes`, F13-1), never a branch in code (G06). Nodes are never removed, only turned off (`active`).
import { z } from 'zod';
import { companyCodesSchema, forCompany } from './company-scope';

const key = z.string().min(1).max(100);

/** The icons the app shell can draw (frontend/src/ui/AppShell.tsx iconPaths); anything else is refused. */
export const MENU_ICONS = ['lead', 'account', 'activity', 'report', 'direct', 'opportunity', 'pipeline', 'contract', 'order', 'fulfillment', 'ledger', 'account360', 'analytics', 'ops'] as const;
/** Slots of the mobile bottom bar (the sixth place is "more"). */
export const MENU_MOBILE_SLOTS = 5;
/** Levels of the menu tree. */
export const MENU_MAX_DEPTH = 3;
export const MENU_ID = /^[a-z][a-z0-9_]{0,59}$/;
export const MENU_ROUTE = /^\/[a-z0-9\-/]{0,99}$/;

export const menuNodeSchema = z.object({
  id: z.string().regex(MENU_ID),
  parentId: z.string().regex(MENU_ID).nullable(),
  labelKey: key,
  order: z.number().int().default(0),
  icon: z.enum(MENU_ICONS).optional(),
  /** An engine object: the address is /engine/<object>, shown to those who may read it. */
  object: z.string().max(100).regex(/^[a-z][a-z0-9_]*$/).optional(),
  /** A fixed address: an older screen, or an engine box. Not with `object`. */
  route: z.string().regex(MENU_ROUTE).optional(),
  /** The place in the mobile bottom bar, 1 to 5. Without one the node goes to "more". */
  mobile: z.number().int().min(1).max(MENU_MOBILE_SLOTS).optional(),
  /** The companies (crm_company codes) that use it. Absent or empty: every company. */
  companyCodes: companyCodesSchema.optional(),
  featureKey: key.optional(),
  permission: key.optional(),
  active: z.boolean().default(true),
}).strict();
export type MenuNode = z.infer<typeof menuNodeSchema>;

export const engineMenuSchema = z.object({ nodes: z.array(menuNodeSchema).max(300) }).strict();
export type EngineMenu = z.infer<typeof engineMenuSchema>;

/** Does a node with these companies apply to this company? */
export const menuForCompany = (node: Pick<MenuNode, 'companyCodes'>, companyCode: string | undefined): boolean =>
  forCompany(node, companyCode);
