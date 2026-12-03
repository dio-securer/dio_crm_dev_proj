// The menu editor's server side (F12-3, F12-4): the menu nodes with their names in every locale, staging a change list
// (menu-edit.ts), and "see as this role". Admin work only (config.edit); publish and rollback stay the version routes
// (config.publish.scope). A staged version has passed the change checks, the load checks and the comparison with the
// published version (ADR 0004); it names its base (STALE_BASE). Admin links are not in the menu, so no publish can take
// the editors away from an admin (they show to config.edit whatever the menu says).
import { MENU_ICONS, MENU_MOBILE_SLOTS, REQUIRED_LOCALES, diffBundles } from '@dio-crm/contracts/metadata';
import type { MenuNode, MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import { menuPreview, profileRoles } from '../menu/preview';
import type { MenuPreview } from '../menu/preview';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { FieldEditError } from './field-admin';
import { MENU_FILE, applyMenuChanges } from './menu-edit';

export interface MenuEditorNode extends MenuNode { labels: Record<string, string> }
export interface MenuEditorIndex {
  nodes: MenuEditorNode[];
  objects: { key: string; label: Record<string, string> }[];
  roles: string[];
  icons: readonly string[];
  mobileSlots: number;
  locales: readonly string[];
  publishedVersionId: number;
  canPublish: boolean;
}
export interface MenuStageInput { changes: unknown; baseVersionId: number; note?: string }
const ROLE = /^[A-Z][A-Z0-9_]{0,49}$/;
/** A whole number given as a number or as its decimal text; NaN otherwise. */
const wholeNumber = (raw: unknown): number => (typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' && raw.length <= 11 ? Number(raw) : NaN);
const isMenuFile = (path: string) => path === MENU_FILE || /^metadata\/terms\/[^/]+\/menu\.json$/.test(path);

export class MenuAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  private async model() {
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    return { base, model };
  }

  async index(actor: VersionActor): Promise<MenuEditorIndex> {
    needEdit(actor);
    const { base, model } = await this.model();
    const names = (key: string) => Object.fromEntries(REQUIRED_LOCALES.map(l => [l, model.term(key, l) ?? '']));
    const nodes = (model.bundle.menu?.nodes ?? []).map(n => ({ ...n, labels: names(n.labelKey) }));
    const objects = model.objectKeys().map(key => ({ key, label: names(model.object(key)!.object.labelKey) }));
    return { nodes, objects, roles: profileRoles(model), icons: MENU_ICONS, mobileSlots: MENU_MOBILE_SLOTS, locales: REQUIRED_LOCALES, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** F12-4: the menu and object access of one role in one company, from the published settings. Nobody signs in as anyone. */
  async preview(query: { role?: unknown; companyId?: unknown; locale?: unknown }, actor: VersionActor): Promise<MenuPreview> {
    needEdit(actor);
    const role = typeof query.role === 'string' ? query.role : '';
    const companyId = wholeNumber(query.companyId);
    const locale = typeof query.locale === 'string' && (REQUIRED_LOCALES as readonly string[]).includes(query.locale) ? query.locale : undefined;
    if (!ROLE.test(role) || !Number.isSafeInteger(companyId) || !locale) throw new VersionError('BAD_REQUEST');
    const { model } = await this.model();
    return menuPreview(model, role, companyId, locale);
  }

  /** Stages the change list. 409 STALE_BASE, 422 FIELD_EDIT_NOT_ALLOWED (refusals), INVALID_METADATA or INCOMPATIBLE. */
  async stage(input: MenuStageInput, actor: VersionActor): Promise<{ id: number }> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    const applied = applyMenuChanges(base.files, model.bundle, input.changes);
    if (applied.refusals.length) throw new FieldEditError(applied.refusals);
    const loaded = loadRuntimeModel(applied.files);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    const broken = diffBundles(model.bundle, loaded.model.bundle).filter(i => i.severity === 'error');
    if (broken.length) throw new VersionError('INCOMPATIBLE', broken);
    return { id: await this.versions.stage(applied.files, who, input.note, base.id) };
  }

  /** The menu files of version `versionId` that differ from its base (a removed file: content null). */
  async changedFiles(versionId: number, actor: VersionActor): Promise<{ path: string; content: string | null }[]> {
    needEdit(actor);
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const contentIn = (files: readonly MetadataFile[] | undefined, p: string) => files?.find(f => f.path === p)?.content ?? null;
    const paths = [...new Set([...v.files, ...(base?.files ?? [])].map(f => f.path))].filter(isMenuFile).sort();
    return paths.map(p => ({ path: p, content: contentIn(v.files, p) })).filter(f => (base ? contentIn(base.files, f.path) !== f.content : f.content !== null));
  }
}
