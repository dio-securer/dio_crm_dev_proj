// The code editor's server side (F11-4): the code groups with their values, and staging a version made by applying a change
// list to the published files (code-edit.ts). Admin work only (config.edit); publish and rollback stay the version routes
// (config.publish.scope). A staged version has passed the change checks, the load checks and the comparison with the
// published version (ADR 0004): a refused change never becomes a version. It names its base (STALE_BASE).
import { REQUIRED_LOCALES, diffBundles } from '@dio-crm/contracts/metadata';
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { FieldEditError } from './field-admin';
import { applyCodeChanges, codeGroupLock, codeGroupUses } from './code-edit';
import type { CodeLock } from './code-edit';

export interface CodeEditorValue { code: string; labels: Record<string, string>; active: boolean }
export interface CodeEditorGroup { key: string; uses: string[]; lock?: CodeLock; count: number; active: number }
export interface CodeEditorIndex { groups: CodeEditorGroup[]; locales: readonly string[]; publishedVersionId: number; canPublish: boolean }
export interface CodeEditorModel extends CodeEditorGroup { values: CodeEditorValue[]; publishedVersionId: number; canPublish: boolean }
export interface CodeStageInput { changes: unknown; baseVersionId: number; note?: string }

const GROUP = /^[a-z][a-z0-9_]{0,99}$/;
const isCodeFile = (path: string) => path.startsWith('metadata/codes/') || path.startsWith('metadata/terms/');

export class CodeAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  private async model() {
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    return { base, model };
  }

  /** Every code group: the fields that use it, why it is shown only (lock), and how many values are in use. */
  async index(actor: VersionActor): Promise<CodeEditorIndex> {
    needEdit(actor);
    const { base, model } = await this.model();
    const groups = (model.bundle.codes?.groups ?? []).map(g => {
      const lock = codeGroupLock(model.bundle, g.key);
      return { key: g.key, uses: codeGroupUses(model.bundle, g.key), ...(lock ? { lock } : {}), count: g.values.length, active: g.values.filter(v => v.active).length };
    }).sort((a, b) => a.key.localeCompare(b.key));
    return { groups, locales: REQUIRED_LOCALES, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** One group's values in order, with their labels in every locale. */
  async group(key: string, actor: VersionActor): Promise<CodeEditorModel> {
    needEdit(actor);
    const { base, model } = await this.model();
    const g = GROUP.test(key) ? (model.bundle.codes?.groups ?? []).find(x => x.key === key) : undefined;
    if (!g) throw new VersionError('NOT_FOUND');
    const lock = codeGroupLock(model.bundle, key);
    const values = model.codeValues(key).map(v => ({ code: v.code, labels: Object.fromEntries(REQUIRED_LOCALES.map(l => [l, model.term(v.labelKey, l) ?? ''])), active: v.active }));
    return { key, uses: codeGroupUses(model.bundle, key), ...(lock ? { lock } : {}), count: values.length, active: values.filter(v => v.active).length, values, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** Stages the change list. 409 STALE_BASE, 422 FIELD_EDIT_NOT_ALLOWED (refusals), INVALID_METADATA or INCOMPATIBLE. */
  async stage(input: CodeStageInput, actor: VersionActor): Promise<{ id: number }> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    const applied = applyCodeChanges(base.files, model.bundle, input.changes);
    if (applied.refusals.length) throw new FieldEditError(applied.refusals);
    const loaded = loadRuntimeModel(applied.files);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    const broken = diffBundles(model.bundle, loaded.model.bundle).filter(i => i.severity === 'error');
    if (broken.length) throw new VersionError('INCOMPATIBLE', broken);
    return { id: await this.versions.stage(applied.files, who, input.note, base.id) };
  }

  /** The code and term files of version `versionId` that differ from its base (a removed file: content null). */
  async changedFiles(versionId: number, actor: VersionActor): Promise<{ path: string; content: string | null }[]> {
    needEdit(actor);
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const contentIn = (files: readonly MetadataFile[] | undefined, p: string) => files?.find(f => f.path === p)?.content ?? null;
    const paths = [...new Set([...v.files, ...(base?.files ?? [])].map(f => f.path))].filter(isCodeFile).sort();
    return paths.map(p => ({ path: p, content: contentIn(v.files, p) })).filter(f => (base ? contentIn(base.files, f.path) !== f.content : f.content !== null));
  }
}
