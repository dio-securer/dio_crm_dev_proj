// The workflow editor's server side (F4-4/F4-5, docs/framework/design/F4-flow.md): read one object's workflow map with what
// the editor may choose from, and stage a version in which only that object's workflow.json changed. Admin work only
// (config.edit); publish and rollback stay the usual version routes (config.publish.scope). The map is checked with the
// load checks (F4-1) before it is staged, so a wrong map never becomes a version.
import { canonicalJson } from '@dio-crm/contracts/metadata';
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import { ADMIN_PERMISSIONS } from '../security/permissions';
import { STATE_FIELD } from '../records/workflow';
import type { Workflow } from '../records/workflow';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';

export interface WorkflowEditorModel {
  object: string;
  /** The map in the published version, or undefined when the object has none yet. */
  workflow?: Workflow;
  /** The codes of the state field's code group: the only states the editor offers. `label` is in the asked locale. */
  states: { code: string; labelKey: string; label: string }[];
  /** The object's actions with steps: the only actions a transition may use. */
  actions: { key: string; labelKey: string; label: string }[];
  /** Fields a guard may name. */
  fields: { key: string; type: string; labelKey: string; label: string }[];
  /** Whether the reader may publish and roll back (config.publish.scope): the screen hides those buttons otherwise. */
  canPublish: boolean;
}

const KEY = /^[a-z][a-z0-9_]{0,99}$/;
const workflowPath = (objectKey: string) => `metadata/objects/${objectKey}/workflow.json`;

function needEdit(actor: VersionActor): string {
  if (!actor || typeof actor.userId !== 'string' || !actor.userId || !Array.isArray(actor.permissions) || !actor.permissions.includes(ADMIN_PERMISSIONS.edit)) throw new VersionError('FORBIDDEN');
  return actor.userId;
}

export class WorkflowAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  private async publishedFiles(): Promise<MetadataFile[]> {
    const v = await this.versions.published();
    if (!v) throw new VersionError('NO_PUBLISHED');
    return v.files;
  }

  async read(objectKey: string, actor: VersionActor, locale = 'ko-KR'): Promise<WorkflowEditorModel> {
    needEdit(actor);
    const model = loadRuntimeModel(await this.publishedFiles()).model;
    const ob = KEY.test(objectKey) ? model?.object(objectKey) : undefined;
    if (!model || !ob) throw new VersionError('NOT_FOUND');
    const group = model.field(objectKey, STATE_FIELD)?.enumCodeGroup;
    const label = (key: string) => model.term(key, locale) ?? key;
    return {
      object: objectKey,
      ...(ob.workflow ? { workflow: ob.workflow } : {}),
      states: group ? model.codeValues(group).map(c => ({ code: c.code, labelKey: c.labelKey, label: label(c.labelKey) })) : [],
      actions: (ob.actions?.actions ?? []).filter(a => a.steps?.length).map(a => ({ key: a.key, labelKey: a.labelKey, label: label(a.labelKey) })),
      fields: ob.object.fields.filter(f => !f.deprecated).map(f => ({ key: f.key, type: f.type, labelKey: f.labelKey, label: label(f.labelKey) })),
      canPublish: actor.permissions.includes(ADMIN_PERMISSIONS.publish),
    };
  }

  /** Stages the published files with this object's workflow.json replaced by `workflow`; refuses (422) a map the load checks reject. */
  async stage(objectKey: string, workflow: unknown, actor: VersionActor, note?: string): Promise<number> {
    const who = needEdit(actor);
    const files = await this.publishedFiles();
    if (!KEY.test(objectKey) || !files.some(f => f.path === `metadata/objects/${objectKey}/object.json`)) throw new VersionError('NOT_FOUND');
    if (typeof workflow !== 'object' || workflow === null || Array.isArray(workflow)) throw new VersionError('INVALID_METADATA');
    const next = [...files.filter(f => f.path !== workflowPath(objectKey)), { path: workflowPath(objectKey), content: canonicalJson(workflow) }];
    const loaded = loadRuntimeModel(next);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    return this.versions.stage(next, who, note);
  }
}
