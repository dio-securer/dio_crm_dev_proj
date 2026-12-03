// The dictionary editor's server side (F12-6, docs/framework/design/F12-design.md §6): every text key with its text in each
// language, by prefix (lead, account, engine, menu, code …) or by a search, the keys missing a language, and staging changed
// texts of existing keys. New keys come with the field, menu and code editors; this editor only changes texts. Admin work
// only (config.edit); publish and rollback stay the version routes. A staged version has passed the load checks and the
// comparison with the published version (ADR 0004); it names its base (STALE_BASE).
import { REQUIRED_LOCALES, canonicalJson, diffBundles, namespaceOf } from '@dio-crm/contracts/metadata';
import type { MetadataFile } from '@dio-crm/contracts/metadata';
import { loadRuntimeModel } from '../model';
import type { RuntimeModel } from '../model';
import type { MetadataVersions } from './service';
import type { VersionActor } from './admin';
import { VersionError } from './types';
import { canPublish, needEdit, publishedBase } from './editor-base';
import { FieldEditError } from './field-admin';
import { MAX_CHANGES, isPlain } from './field-edit-input';
import type { FieldRefusal, FieldRefusalReason } from './field-edit-input';

export interface TermEntry { key: string; texts: Record<string, string>; missing: string[] }
export interface TermIndex { prefixes: { prefix: string; count: number; missing: number }[]; locales: readonly string[]; publishedVersionId: number; canPublish: boolean }
export interface TermPage { entries: TermEntry[]; total: number; publishedVersionId: number; canPublish: boolean }
export interface TermStageInput { changes: unknown; baseVersionId: number; note?: string }
export const TERM_PAGE_MAX = 500;
export const MAX_TERM_TEXT = 2000;
const PREFIX = /^[a-z][a-zA-Z0-9_]{0,59}$/;
const isTermFile = (path: string) => /^metadata\/terms\/[^/]+\/[^/]+\.json$/.test(path);

function entries(model: RuntimeModel): TermEntry[] {
  const keys = [...new Set((model.bundle.terms?.translations ?? []).map(t => t.termKey))].sort();
  return keys.map(key => {
    const texts = Object.fromEntries(REQUIRED_LOCALES.map(l => [l, model.term(key, l) ?? '']));
    return { key, texts, missing: REQUIRED_LOCALES.filter(l => !texts[l]) };
  });
}

export class TermAdmin {
  constructor(private readonly versions: MetadataVersions) {}

  private async model() {
    const base = await publishedBase(this.versions);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    return { base, model };
  }

  async index(actor: VersionActor): Promise<TermIndex> {
    needEdit(actor);
    const { base, model } = await this.model();
    const by = new Map<string, { count: number; missing: number }>();
    for (const e of entries(model)) {
      const p = namespaceOf(e.key), v = by.get(p) ?? { count: 0, missing: 0 };
      v.count++; if (e.missing.length) v.missing++;
      by.set(p, v);
    }
    const prefixes = [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([prefix, v]) => ({ prefix, ...v }));
    return { prefixes, locales: REQUIRED_LOCALES, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** The keys of one prefix, or the keys whose key or text holds `q` (case ignored); `missing` keeps only those missing a language. */
  async list(query: { prefix?: unknown; q?: unknown; missing?: unknown }, actor: VersionActor): Promise<TermPage> {
    needEdit(actor);
    const prefix = typeof query.prefix === 'string' && query.prefix ? query.prefix : undefined;
    const q = typeof query.q === 'string' ? query.q.trim().toLowerCase().slice(0, 100) : '';
    if ((prefix !== undefined && !PREFIX.test(prefix)) || (prefix === undefined && !q)) throw new VersionError('BAD_REQUEST');
    const { base, model } = await this.model();
    const found = entries(model).filter(e => (prefix === undefined || namespaceOf(e.key) === prefix)
      && (!q || e.key.toLowerCase().includes(q) || Object.values(e.texts).some(t => t.toLowerCase().includes(q)))
      && (query.missing !== 'true' || e.missing.length > 0));
    return { entries: found.slice(0, TERM_PAGE_MAX), total: found.length, publishedVersionId: base.id, canPublish: canPublish(actor) };
  }

  /** Stages `changes` ([{ key, texts: { <locale>: text } }]) for keys that exist. 409 STALE_BASE, 422 refusals or load checks. */
  async stage(input: TermStageInput, actor: VersionActor): Promise<{ id: number }> {
    const who = needEdit(actor);
    const base = await publishedBase(this.versions, input.baseVersionId);
    const model = loadRuntimeModel(base.files).model;
    if (!model) throw new VersionError('NOT_FOUND');
    const applied = applyTermChanges(base.files, model, input.changes);
    if (applied.refusals.length) throw new FieldEditError(applied.refusals);
    const loaded = loadRuntimeModel(applied.files);
    if (!loaded.model) throw new VersionError('INVALID_METADATA', loaded.issues.filter(i => i.severity === 'error'));
    const broken = diffBundles(model.bundle, loaded.model.bundle).filter(i => i.severity === 'error');
    if (broken.length) throw new VersionError('INCOMPATIBLE', broken);
    return { id: await this.versions.stage(applied.files, who, input.note, base.id) };
  }

  /** The dictionary files of version `versionId` that differ from its base (a removed file: content null). */
  async changedFiles(versionId: number, actor: VersionActor): Promise<{ path: string; content: string | null }[]> {
    needEdit(actor);
    const v = await this.versions.version(versionId);
    if (!v) throw new VersionError('NOT_FOUND');
    const base = v.baseId === undefined ? undefined : await this.versions.version(v.baseId);
    const contentIn = (files: readonly MetadataFile[] | undefined, p: string) => files?.find(f => f.path === p)?.content ?? null;
    const paths = [...new Set([...v.files, ...(base?.files ?? [])].map(f => f.path))].filter(isTermFile).sort();
    return paths.map(p => ({ path: p, content: contentIn(v.files, p) })).filter(f => (base ? contentIn(base.files, f.path) !== f.content : f.content !== null));
  }
}

/** Pure: the published files with changed texts of existing keys; every refusal listed. */
export function applyTermChanges(files: readonly MetadataFile[], model: RuntimeModel, changes: unknown): { files: MetadataFile[]; refusals: FieldRefusal[] } {
  const refusals: FieldRefusal[] = [];
  const refuse = (path: string, reason: FieldRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES * 4) { refuse('/', 'SCHEMA'); return { files: [...files], refusals }; }
  const known = new Set((model.bundle.terms?.translations ?? []).map(t => t.termKey));
  const parsed = new Map<string, Record<string, string>>(), touched = new Set<string>(), seen = new Set<string>();
  const read = (path: string) => {
    if (!parsed.has(path)) { const f = files.find(x => x.path === path); parsed.set(path, f ? JSON.parse(f.content) : {}); }
    return parsed.get(path)!;
  };
  changes.forEach((c, i) => {
    const path = `[#${i}]`;
    if (!isPlain(c) || typeof c.key !== 'string' || !isPlain(c.texts) || Object.keys(c).some(k => k !== 'key' && k !== 'texts')) return refuse(path, 'SCHEMA');
    if (!known.has(c.key)) return refuse(`${path}/key`, 'NOT_FOUND', c.key);
    if (seen.has(c.key)) return refuse(`${path}/key`, 'TWICE', c.key);
    seen.add(c.key);
    for (const [locale, raw] of Object.entries(c.texts)) {
      if (!(REQUIRED_LOCALES as readonly string[]).includes(locale)) { refuse(`${path}/texts/${locale}`, 'SCHEMA'); continue; }
      const text = typeof raw === 'string' ? raw.trim() : '';
      if (!text || text.length > MAX_TERM_TEXT) { refuse(`${path}/texts/${locale}`, 'LABEL'); continue; }
      const p = `metadata/terms/${locale}/${namespaceOf(c.key)}.json`, doc = read(p);
      if (doc[c.key] !== text) { doc[c.key] = text; touched.add(p); }
    }
  });
  const out = files.filter(f => !touched.has(f.path)).map(f => ({ path: f.path, content: f.content }));
  for (const p of touched) out.push({ path: p, content: canonicalJson(parsed.get(p)) });
  return { files: out, refusals };
}
