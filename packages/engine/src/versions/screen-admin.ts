// The screen editor's server side (F6-1, docs/framework/design/F6-screen-editor.md): read one screen of an object with what
// the editor needs to draw and preview it, and stage a version in which only that screen file (and, for new sections and
// tabs, the object's two term files) changed. Admin work only (config.edit); publish and rollback stay the version routes
// (config.publish.scope). The edit is limited to placement (screen-edit-check.ts) and passes the load checks before it is
// staged, so a wrong screen never becomes a version. The version names its base, so publishing it after another publish
// is refused (STALE_BASE).
import { REQUIRED_LOCALES, canonicalJson, isScreenFile, screenEntryFiles } from '@dio-crm/contracts/metadata';
import type { MetadataFile, ScreenEntry } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import { buildUiModel } from '../ui-model';
import type { UiModel } from '../ui-model';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { checkScreenEdit } from './screen-edit-check';
import type { NewLabel, ScreenRefusal } from './screen-edit-check';

export interface ScreenEditorModel {
  object: string;
  screen: string;
  /** The object's screens, for the screen picker. */
  screens: string[];
  /** The screen as published: the editor's starting point. */
  entry: ScreenEntry;
  /** The object's published UI model in the asked locale: field labels and types, translated titles, for the preview. */
  ui: UiModel;
  publishedVersionId: number;
  canPublish: boolean;
}

/** SCREEN_EDIT_NOT_ALLOWED with every refusal (which path, why). */
export class ScreenEditError extends VersionError {
  constructor(readonly refusals: ScreenRefusal[]) { super('SCREEN_EDIT_NOT_ALLOWED'); }
}

export interface ScreenStageInput { screen: unknown; newLabels?: unknown; baseVersionId: number; note?: string }

const KEY = /^[a-z][a-z0-9_]{0,99}$/;
const SCREEN = /^[a-z][a-z0-9_-]{0,99}$/;
export const screenPath = (objectKey: string, screenKey: string) => `metadata/objects/${objectKey}/screens/${screenKey}.json`;
export const termPath = (locale: string, namespace: string) => `metadata/terms/${locale}/${namespace}.json`;
const pathsOf = (objectKey: string, screenKey: string) => [screenPath(objectKey, screenKey), ...REQUIRED_LOCALES.map(l => termPath(l, objectKey))];
/** F10-6: the place of a path among the editor's files (the screen file or its chunks first, then the terms), or -1. */
function placeOf(objectKey: string, screenKey: string, path: string): number {
  const paths = pathsOf(objectKey, screenKey), chunk = screenPath(objectKey, screenKey).replace(/\.json$/, '/');
  if (path.startsWith(chunk) && /^\d{2}\.json$/.test(path.slice(chunk.length))) return 0;
  return paths.indexOf(path);
}

function withTerms(files: MetadataFile[], namespace: string, labels: NewLabel[]): MetadataFile[] {
  if (!labels.length) return files;
  return REQUIRED_LOCALES.reduce((acc, locale) => {
    const path = termPath(locale, namespace), old = acc.find(f => f.path === path);
    const map: Record<string, string> = old ? JSON.parse(old.content) : {};
    for (const l of labels) map[l.key] = l[locale];
    return [...acc.filter(f => f.path !== path), { path, content: canonicalJson(map) }];
  }, files);
}

/** F6-4: what the settings editors can open: every object with its screens (files at the editor's path) and its workflow. */
export interface EditorIndex { objects: { object: string; label: string; screens: string[]; workflow: boolean }[] }

export class ScreenAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  async index(actor: VersionActor, locale = 'ko-KR'): Promise<EditorIndex> {
    needEdit(actor);
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    const has = (key: string, screen: string) => base.files.some(f => isScreenFile(f.path, key, screen));
    return { objects: model.objectKeys().map(key => {
      const ob = model.object(key)!;
      return { object: key, label: model.term(ob.object.labelKey, locale) ?? key,
        screens: ob.screens.map(s => s.screen.screenKey).filter(k => SCREEN.test(k) && has(key, k)), workflow: ob.workflow !== undefined };
    }).filter(o => KEY.test(o.object)) };
  }

  async read(objectKey: string, screenKey: string, actor: VersionActor, locale = 'ko-KR'): Promise<ScreenEditorModel> {
    needEdit(actor);
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    const ob = KEY.test(objectKey) && SCREEN.test(screenKey) ? model?.object(objectKey) : undefined;
    const entry = ob?.screens.find(s => s.screen.screenKey === screenKey);
    const ui = model && entry ? buildUiModel(model, objectKey, locale) : undefined;
    if (!ob || !entry || !ui || !base.files.some(f => isScreenFile(f.path, objectKey, screenKey))) throw new VersionError('NOT_FOUND');
    return { object: objectKey, screen: screenKey, screens: ob.screens.map(s => s.screen.screenKey), entry, ui, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** Stages the edited screen. 409 STALE_BASE, 422 SCREEN_EDIT_NOT_ALLOWED (refusals) or 422 INVALID_METADATA (load checks). */
  async stage(objectKey: string, screenKey: string, input: ScreenStageInput, actor: VersionActor): Promise<number> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    const mine = (path: string) => isScreenFile(path, objectKey, screenKey);
    const published = KEY.test(objectKey) && SCREEN.test(screenKey) && base.files.some(f => mine(f.path))
      ? model?.object(objectKey)?.screens.find(s => s.screen.screenKey === screenKey) : undefined;
    if (!model || !published) throw new VersionError('NOT_FOUND');
    const termExists = (key: string) => REQUIRED_LOCALES.some(l => model.term(key, l) !== undefined);
    const check = checkScreenEdit(published, input.screen, input.newLabels, termExists);
    if (check.refusals.length || !check.entry) throw new ScreenEditError(check.refusals);
    // F10-5: written back as one file or as chunks (whichever fits), the old file or chunks taken away.
    const next = withTerms([...base.files.filter(f => !mine(f.path)), ...screenEntryFiles(objectKey, check.entry)], objectKey, check.labels);
    const loaded = loadRuntimeModel(next);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    return this.versions.stage(next, who, input.note, base.id);
  }

  /**
   * The files of version `versionId` that the screen editor may have changed (the screen and the object's term files),
   * only those that differ from the version it was staged on: put them at the same paths in the repository (a PR) so the
   * repository stays the source. Without a base (not an editor version) every one of those files is returned.
   */
  async changedFiles(objectKey: string, screenKey: string, versionId: number, actor: VersionActor): Promise<MetadataFile[]> {
    needEdit(actor);
    if (!KEY.test(objectKey) || !SCREEN.test(screenKey)) throw new VersionError('NOT_FOUND');
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const at = (path: string) => placeOf(objectKey, screenKey, path);
    return v.files.filter(f => at(f.path) >= 0 && base?.files.find(b => b.path === f.path)?.content !== f.content)
      .sort((a, b) => at(a.path) - at(b.path) || a.path.localeCompare(b.path)).map(f => ({ path: f.path, content: f.content }));
  }
}
