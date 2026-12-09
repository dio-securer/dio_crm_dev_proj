// The field editor's server side (F8-1, docs/framework/design/F8-fields.md §5): read an object's fields with what the editor
// needs, and stage a version made by applying a change list to the published files (field-edit.ts). Admin work only
// (config.edit); publish and rollback stay the version routes. A staged version has passed the change checks, the load
// checks, and the comparison with the published version (ADR 0004, D01-D03 and the other errors): a refused change never
// becomes a version. The version names its base (STALE_BASE), as the other editors do.
import { REQUIRED_LOCALES, diffBundles } from '@dio-crm/contracts/metadata';
import type { MetadataBundle, MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { applyFieldChanges, objectDir } from './field-edit';
import { fieldUses } from './field-uses';
import type { FieldRefusal } from './field-edit-input';

export interface FieldEditorOption { code: string; labels: Record<string, string>; active: boolean }
export interface FieldEditorField {
  key: string; type: string; label: string; labels: Record<string, string>; required: boolean; system: boolean; hidden: boolean;
  maxLength?: number; precision?: number; scale?: number; options?: FieldEditorOption[];
  /** F10-1: the input format and range. */
  format?: string; min?: number; max?: number;
  /** Places that keep the field from being hidden (metadata paths); empty when it can be hidden. */
  uses: string[];
  /** The choices are the workflow's states: changed in the workflow editor only. */
  workflowState?: boolean;
  /** F13-3: the companies that use the field; absent: every company. */
  companyCodes?: string[];
}
export interface FieldEditorModel {
  object: string; label: string; locales: readonly string[];
  fields: FieldEditorField[];
  /** Where a new field can be put: each screen with its sections. */
  screens: { key: string; sections: { id: string; label: string }[] }[];
  publishedVersionId: number; canPublish: boolean;
  /** F13-3: the editor's company (new fields are used by it only) and every company code the settings name, for the usage table. */
  companyCode?: string; companyCodes: string[];
}

/** FIELD_EDIT_NOT_ALLOWED with every refusal. */
export class FieldEditError extends VersionError {
  constructor(readonly refusals: FieldRefusal[]) { super('FIELD_EDIT_NOT_ALLOWED'); }
}
export interface FieldStageInput { changes: unknown; baseVersionId: number; note?: string }
/** F10-3: the stored values of one field with their row counts (the server's database); the actor's company decides the rows. */
export type StoredValues = (actor: VersionActor, objectKey: string, field: string) => Promise<{ value: unknown; count: number }[]>;
/** How many values that are not codes a refusal lists. */
const MAX_MISFITS = 20;

const KEY = /^[a-z][a-z0-9_]{0,99}$/;
const today = () => new Date().toISOString().slice(0, 10);
/** Paths the field editor may change: the object's files, code groups, term files. */
/** F13-3: every company code named by a field, a feature or a menu entry, with the editor's own; sorted. */
function namedCompanies(bundle: MetadataBundle, own: string | undefined): string[] {
  const out = new Set<string>(own ? [own] : []);
  for (const o of bundle.objects) for (const f of o.object.fields) f.companyCodes?.forEach(c => out.add(c));
  for (const f of bundle.features?.items ?? []) f.companyCodes?.forEach(c => out.add(c));
  for (const n of bundle.menu?.nodes ?? []) n.companyCodes?.forEach(c => out.add(c));
  return [...out].sort();
}
const editable = (objectKey: string, path: string) => path.startsWith(`${objectDir(objectKey)}/`) || path.startsWith('metadata/codes/') || path.startsWith('metadata/terms/');

export class FieldAdmin {
  constructor(private readonly versions: MetadataVersions, private readonly storedValues?: StoredValues) {}

  async objects(actor: VersionActor, locale = 'ko-KR'): Promise<{ object: string; label: string }[]> {
    needEdit(actor);
    const model = loadRuntimeModel((await publishedBase(this.versions)).files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    return model.objectKeys().filter(k => KEY.test(k)).map(k => ({ object: k, label: model.term(model.object(k)!.object.labelKey, locale) ?? k }));
  }

  async read(objectKey: string, actor: VersionActor, locale = 'ko-KR'): Promise<FieldEditorModel> {
    needEdit(actor);
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    const ob = KEY.test(objectKey) ? model?.object(objectKey) : undefined;
    if (!model || !ob) throw new VersionError('NOT_FOUND');
    const both = (key: string) => Object.fromEntries(REQUIRED_LOCALES.map(l => [l, model.term(key, l) ?? '']));
    const text = (key: string) => model.term(key, locale) ?? key;
    const uses = fieldUses(model.bundle, objectKey);
    return {
      object: objectKey, label: text(ob.object.labelKey), locales: REQUIRED_LOCALES,
      fields: ob.object.fields.map(f => ({
        key: f.key, type: f.type, label: text(f.labelKey), labels: both(f.labelKey), required: f.required, system: f.system, hidden: f.deprecated !== undefined,
        ...(f.maxLength !== undefined ? { maxLength: f.maxLength } : {}), ...(f.precision !== undefined ? { precision: f.precision } : {}), ...(f.scale !== undefined ? { scale: f.scale } : {}),
        ...(f.format ? { format: f.format } : {}), ...(f.min !== undefined ? { min: f.min } : {}), ...(f.max !== undefined ? { max: f.max } : {}),
        ...(f.type === 'enum' && f.enumCodeGroup ? { options: model.codeValues(f.enumCodeGroup).map(c => ({ code: c.code, labels: both(c.labelKey), active: c.active })) } : {}),
        uses: uses.get(f.key) ?? [],
        ...(ob.workflow && f.key === 'status' ? { workflowState: true } : {}),
        ...(f.companyCodes?.length ? { companyCodes: [...f.companyCodes] } : {}),
      })),
      screens: ob.screens.map(s => ({ key: s.screen.screenKey, sections: s.screen.sections.map(x => ({ id: x.id, label: x.titleKey ? text(x.titleKey) : x.id })) })),
      publishedVersionId: base.id, canPublish: canPublish(actor),
      ...(actor.companyCode ? { companyCode: actor.companyCode } : {}), companyCodes: namedCompanies(model.bundle, actor.companyCode),
    };
  }

  /** Stages the change list. 409 STALE_BASE, 422 FIELD_EDIT_NOT_ALLOWED (refusals) or 422 INVALID_METADATA (load checks) or INCOMPATIBLE (D01-D03 ...). */
  async stage(objectKey: string, input: FieldStageInput, actor: VersionActor): Promise<{ id: number; notes: FieldRefusal[] }> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    if (!model || !KEY.test(objectKey) || !model.object(objectKey)) throw new VersionError('NOT_FOUND');
    const applied = applyFieldChanges(base.files, model.bundle, objectKey, input.changes, today(), actor.companyCode);
    if (applied.refusals.length) throw new FieldEditError(applied.refusals);
    const loaded = loadRuntimeModel(applied.files);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    const broken = diffBundles(model.bundle, loaded.model.bundle).filter(i => i.severity === 'error');
    if (broken.length) throw new VersionError('INCOMPATIBLE', broken);
    await this.checkStored(actor, objectKey, applied.typeChanges ?? [], loaded.model);
    return { id: await this.versions.stage(applied.files, who, input.note, base.id), notes: applied.notes };
  }

  /** F10-3: a text field becomes a choice only when every stored value is a code of its group (or empty). */
  private async checkStored(actor: VersionActor, objectKey: string, changes: { key: string; group: string }[], model: NonNullable<ReturnType<typeof loadRuntimeModel>['model']>) {
    const refusals: FieldRefusal[] = [];
    for (const { key, group } of changes) {
      // Without the database the values cannot be checked: refused rather than trusted.
      if (!this.storedValues) { refusals.push({ path: key, reason: 'TYPE_CHANGE_DATA' }); continue; }
      const codes = new Set(model.codeValues(group).map(c => c.code));
      const misfits = (await this.storedValues(actor, objectKey, key)).filter(v => v.value !== null && v.value !== '' && !codes.has(String(v.value)));
      for (const m of misfits.slice(0, MAX_MISFITS)) refusals.push({ path: key, reason: 'TYPE_CHANGE_DATA', detail: `${String(m.value)}:${m.count}` });
    }
    if (refusals.length) throw new FieldEditError(refusals);
  }

  /** The files of version `versionId` the field editor may have changed that differ from its base (a removed file: content null). */
  async changedFiles(objectKey: string, versionId: number, actor: VersionActor): Promise<{ path: string; content: string | null }[]> {
    needEdit(actor);
    if (!KEY.test(objectKey)) throw new VersionError('NOT_FOUND');
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const contentIn = (files: readonly MetadataFile[] | undefined, p: string) => files?.find(f => f.path === p)?.content ?? null;
    const paths = [...new Set([...v.files, ...(base?.files ?? [])].map(f => f.path))].filter(p => editable(objectKey, p)).sort();
    return paths.map(p => ({ path: p, content: contentIn(v.files, p) }))
      .filter(f => (base ? contentIn(base.files, f.path) !== f.content : f.content !== null));
  }
}
