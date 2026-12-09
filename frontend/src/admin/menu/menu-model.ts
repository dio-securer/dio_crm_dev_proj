// The menu editor's model (F12-3, docs/framework/design/F12-design.md §3): the published menu nodes with names in both
// languages, a draft the admin changes, and the change list to stage. Nodes are never removed, only turned off. Companies
// are crm_company codes (F13-1); none means every company. The server checks everything again (R01, R04, R07, R13 …).
import { LOCALES } from '../fields/field-model';

export interface MenuNodeModel {
  id: string; parentId: string | null; labelKey: string; order: number; active: boolean; labels: Record<string, string>;
  icon?: string; object?: string; route?: string; mobile?: number; companyCodes?: string[]; featureKey?: string; permission?: string;
}
export interface MenuIndex {
  nodes: MenuNodeModel[]; objects: { key: string; label: Record<string, string> }[]; roles: string[]; icons: string[];
  mobileSlots: number; locales: string[]; publishedVersionId: number; canPublish: boolean;
}
/** A node being edited: companies as the text the admin types ("DIO, PT"); `added` for a node made here. */
export interface DraftNode extends MenuNodeModel { companies: string; added?: boolean }
export type MenuChange = Record<string, unknown> & { op: 'set' | 'add'; id: string };
export type MenuProblem = 'label' | 'mobile' | 'companies' | 'id' | 'target';

export const MENU_ID = /^[a-z][a-z0-9_]{0,59}$/;
export const MENU_ROUTE = /^\/[a-z0-9\-/]{0,99}$/;

export const COMPANY_CODE = /^[A-Za-z0-9_-]{1,30}$/;
export const companiesText = (codes: readonly string[] | undefined) => (codes ?? []).join(', ');
/** The company codes of a company text, sorted and unique; undefined when a part is not a code. */
export function companiesOf(text: string): string[] | undefined {
  const parts = text.split(/[,\s]+/).filter(Boolean);
  if (parts.some(p => !COMPANY_CODE.test(p))) return undefined;
  return [...new Set(parts)].sort();
}

export const draftOf = (nodes: readonly MenuNodeModel[]): DraftNode[] =>
  nodes.map(n => ({ ...n, labels: { ...n.labels }, companies: companiesText(n.companyCodes) }));

/** The nodes in tree order with their depth (parents first, then by order); a node whose parent is missing comes last. */
export function treeOrder<T extends { id: string; parentId: string | null; order: number }>(nodes: readonly T[]): { node: T; depth: number }[] {
  const out: { node: T; depth: number }[] = [], placed = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    if (depth > 4) return;
    [...nodes].filter(n => n.parentId === parent).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).forEach(n => {
      if (placed.has(n.id)) return;
      placed.add(n.id); out.push({ node: n, depth }); walk(n.id, depth + 1);
    });
  };
  walk(null, 1);
  nodes.filter(n => !placed.has(n.id)).forEach(n => out.push({ node: n, depth: 1 }));
  return out;
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => (a ?? []).join() === (b ?? []).join();

/** The change list: one `set` per changed published node (only what changed), one `add` per new node. */
export function menuChangesOf(published: readonly MenuNodeModel[], draft: readonly DraftNode[]): MenuChange[] {
  return draft.flatMap((d): MenuChange[] => {
    const labels = Object.fromEntries(LOCALES.map(l => [l, (d.labels[l] ?? '').trim()]));
    if (d.added) return [{ op: 'add', id: d.id.trim(), parentId: d.parentId, order: d.order, labels, ...(d.object ? { object: d.object } : {}), ...(d.route ? { route: d.route.trim() } : {}), ...(d.icon ? { icon: d.icon } : {}) }];
    const p = published.find(n => n.id === d.id);
    if (!p) return [];
    const c: MenuChange = { op: 'set', id: d.id };
    if (LOCALES.some(l => labels[l] !== p.labels[l])) c.labels = labels;
    if (d.parentId !== p.parentId) c.parentId = d.parentId;
    if (d.order !== p.order) c.order = d.order;
    if (d.active !== p.active) c.active = d.active;
    if ((d.mobile ?? null) !== (p.mobile ?? null)) c.mobile = d.mobile ?? null;
    if ((d.icon ?? null) !== (p.icon ?? null)) c.icon = d.icon ?? null;
    const codes = companiesOf(d.companies);
    if (codes && !sameList(codes, p.companyCodes)) c.companyCodes = codes;
    return Object.keys(c).length > 2 ? [c] : [];
  });
}

/** What keeps the draft from being staged; the server checks again. */
export function menuProblemsOf(draft: readonly DraftNode[]): MenuProblem[] {
  const out = new Set<MenuProblem>();
  if (draft.some(d => LOCALES.some(l => !(d.labels[l] ?? '').trim()))) out.add('label');
  const slots = draft.filter(d => d.active && d.mobile !== undefined).map(d => d.mobile);
  if (slots.some((s, i) => slots.indexOf(s) !== i)) out.add('mobile');
  if (draft.some(d => !companiesOf(d.companies))) out.add('companies');
  const ids = draft.map(d => d.id.trim());
  if (draft.some(d => d.added && (!MENU_ID.test(d.id.trim()) || ids.filter(x => x === d.id.trim()).length > 1))) out.add('id');
  if (draft.some(d => d.added && d.route !== undefined && !MENU_ROUTE.test(d.route.trim()))) out.add('target');
  return [...out];
}
