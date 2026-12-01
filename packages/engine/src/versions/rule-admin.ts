// The rule editor's server side (F7-4, docs/framework/design/F7-rules.md §5): read an object's rules with what the editor
// needs (fields with types and choices, engine actions, the rules' messages), and stage a version in which only the
// object's rules.json and its two term files changed. Admin work only (config.edit); publish and rollback stay the version
// routes. The rules pass the load checks (the metamodel and the engine's tighten-only checks E01-E04) before they are
// staged. Messages live under `<object>.rule.<id>`: the editor writes only that namespace. The version names its base
// (STALE_BASE), as the screen and workflow editors do.
import { OBJECT_FILE_SCHEMAS, REQUIRED_LOCALES, canonicalJson } from '@dio-crm/contracts/metadata';
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import type { RuntimeModel } from '../model';
import type { RuleDef } from '../rules/effects';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { termPath } from './screen-admin';

export interface RuleEditorField { key: string; label: string; type: string; required: boolean; system?: boolean; options?: { code: string; label: string }[] }
export interface RuleEditorModel {
  object: string; label: string;
  /** The rules as published ([] when the object has none): the editor's starting point. */
  rules: RuleDef[];
  /** Fields a rule may read or target (system fields only to read), with their types and choices in the locale. */
  fields: RuleEditorField[];
  /** Engine actions a rule may turn off. */
  actions: { key: string; label: string }[];
  /** Each rule message key with its text in every required locale. */
  messages: Record<string, Record<string, string>>;
  publishedVersionId: number; canPublish: boolean;
}
export type RuleEditRefusalReason = 'SCHEMA' | 'ENTITY' | 'MESSAGE_KEY' | 'MESSAGE_TEXT' | 'MESSAGE_MISSING' | 'MESSAGE_UNUSED';
export interface RuleEditRefusal { path: string; reason: RuleEditRefusalReason; detail?: string }
/** RULE_EDIT_NOT_ALLOWED with every refusal. */
export class RuleEditError extends VersionError {
  constructor(readonly refusals: RuleEditRefusal[]) { super('RULE_EDIT_NOT_ALLOWED'); }
}
export interface RuleStageInput { rules: unknown; messages?: unknown; baseVersionId: number; note?: string }

const KEY = /^[a-z][a-z0-9_]{0,99}$/;
const MAX_MESSAGE = 300;
export const rulesPath = (objectKey: string) => `metadata/objects/${objectKey}/rules.json`;
export const ruleMessageKey = (objectKey: string, ruleId: string) => `${objectKey}.rule.${ruleId}`;
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function messagesOf(model: RuntimeModel, rules: readonly RuleDef[]): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const r of rules) out[r.errorKey] = Object.fromEntries(REQUIRED_LOCALES.map(l => [l, model.term(r.errorKey, l) ?? '']));
  return out;
}

/** The rules file and the messages the editor sends, checked; every refusal is listed. Messages: `{ key: { locale: text } }`. */
export function checkRuleEdit(objectKey: string, rules: unknown, messages: unknown, termExists: (key: string) => boolean):
  { refusals: RuleEditRefusal[]; file?: { entity: string; rules: RuleDef[] }; labels: Record<string, Record<string, string>> } {
  const refusals: RuleEditRefusal[] = [], labels: Record<string, Record<string, string>> = {};
  const refuse = (path: string, reason: RuleEditRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  const parsed = OBJECT_FILE_SCHEMAS.rules.safeParse({ entity: objectKey, rules });
  if (!parsed.success) { for (const e of parsed.error.issues) refuse(e.path.join('/') || '/', 'SCHEMA', e.message); return { refusals, labels }; }
  const file = parsed.data as { entity: string; rules: RuleDef[] };
  const given = isPlain(messages) ? messages : {};
  const prefix = `${objectKey}.rule.`;
  for (const [key, texts] of Object.entries(given)) {
    if (!key.startsWith(prefix) || !KEY.test(key.slice(prefix.length))) { refuse(`messages/${key}`, 'MESSAGE_KEY'); continue; }
    if (!file.rules.some(r => r.errorKey === key)) { refuse(`messages/${key}`, 'MESSAGE_UNUSED'); continue; }
    const out: Record<string, string> = {};
    for (const l of REQUIRED_LOCALES) {
      const t = isPlain(texts) && typeof texts[l] === 'string' ? (texts[l] as string).trim() : '';
      if (!t || t.length > MAX_MESSAGE) refuse(`messages/${key}/${l}`, 'MESSAGE_TEXT'); else out[l] = t;
    }
    labels[key] = out;
  }
  file.rules.forEach((r, i) => {
    // A message is the editor's own (`<object>.rule.<id>`, sent or already there) or an existing term written in a file.
    if (labels[r.errorKey] || termExists(r.errorKey)) return;
    refuse(`rules[#${i}]/errorKey`, r.errorKey.startsWith(prefix) ? 'MESSAGE_MISSING' : 'MESSAGE_KEY');
  });
  return { refusals, file, labels };
}

export class RuleAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  async read(objectKey: string, actor: VersionActor, locale = 'ko-KR'): Promise<RuleEditorModel> {
    needEdit(actor);
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    const ob = KEY.test(objectKey) ? model?.object(objectKey) : undefined;
    if (!model || !ob) throw new VersionError('NOT_FOUND');
    const text = (key: string) => model.term(key, locale) ?? key;
    const rules = ob.rules?.rules ?? [];
    return {
      object: objectKey, label: text(ob.object.labelKey), rules,
      fields: ob.object.fields.filter(f => f.deprecated === undefined).map(f => ({ key: f.key, label: text(f.labelKey), type: f.type, required: f.required,
        ...(f.system ? { system: true } : {}),
        ...(f.type === 'enum' && f.enumCodeGroup ? { options: model.codeValues(f.enumCodeGroup).filter(c => c.active).map(c => ({ code: c.code, label: text(c.labelKey) })) } : {}) })),
      actions: (ob.actions?.actions ?? []).filter(a => a.enabled && a.steps?.length).map(a => ({ key: a.key, label: text(a.labelKey) })),
      messages: messagesOf(model, rules), publishedVersionId: base.id, canPublish: canPublish(actor),
    };
  }

  /** Stages the edited rules. 409 STALE_BASE, 422 RULE_EDIT_NOT_ALLOWED (refusals) or 422 INVALID_METADATA (load checks, E01-E04). */
  async stage(objectKey: string, input: RuleStageInput, actor: VersionActor): Promise<number> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    if (!model || !KEY.test(objectKey) || !model.object(objectKey)) throw new VersionError('NOT_FOUND');
    const termExists = (key: string) => REQUIRED_LOCALES.every(l => model.term(key, l) !== undefined);
    const check = checkRuleEdit(objectKey, input.rules, input.messages, termExists);
    if (check.refusals.length || !check.file) throw new RuleEditError(check.refusals);
    const path = rulesPath(objectKey);
    let next = base.files.filter(f => f.path !== path);
    // No rules: no file (an object without rules.json has no rules).
    if (check.file.rules.length) next.push({ path, content: canonicalJson(check.file) });
    next = REQUIRED_LOCALES.reduce((acc, locale) => {
      if (!Object.keys(check.labels).length) return acc;
      const tp = termPath(locale, objectKey), old = acc.find(f => f.path === tp);
      const map: Record<string, string> = old ? JSON.parse(old.content) : {};
      for (const [key, texts] of Object.entries(check.labels)) map[key] = texts[locale];
      return [...acc.filter(f => f.path !== tp), { path: tp, content: canonicalJson(map) }];
    }, next);
    const loaded = loadRuntimeModel(next);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    return this.versions.stage(next, who, input.note, base.id);
  }

  /** The files of version `versionId` the rule editor may have changed that differ from its base (rules.json, the two term files; a removed rules.json comes as content null). */
  async changedFiles(objectKey: string, versionId: number, actor: VersionActor): Promise<{ path: string; content: string | null }[]> {
    needEdit(actor);
    if (!KEY.test(objectKey)) throw new VersionError('NOT_FOUND');
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const paths = [rulesPath(objectKey), ...REQUIRED_LOCALES.map(l => termPath(l, objectKey))];
    const contentIn = (files: readonly MetadataFile[] | undefined, p: string) => files?.find(f => f.path === p)?.content ?? null;
    return paths.map(p => ({ path: p, content: contentIn(v.files, p) }))
      .filter(f => (base ? contentIn(base.files, f.path) !== f.content : f.content !== null));
  }
}
