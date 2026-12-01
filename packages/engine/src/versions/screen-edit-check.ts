// What the screen editor may change (F6-1, docs/framework/design/F6-screen-editor.md): the placement of a screen only.
// A field's section, order and visibility; a section's tab, order and columns; a tab's order; new sections and tabs with a
// title in both languages; removing them (the load checks refuse a removal that leaves a field or section without a home).
// Read-only and required stay settings-file work: read-only is a rule the API enforces, so loosening it would widen writes.
// Pure: compares the published screen with the edited one and lists every refusal. No IO.
import { REQUIRED_LOCALES, canonicalJson, screenEntrySchema } from '@dio-crm/contracts/metadata';
import type { ScreenEntry } from '@dio-crm/contracts/metadata';

export type ScreenRefusalReason =
  | 'SCHEMA' | 'SCREEN_IDENTITY' | 'FIELD_ADDED' | 'FIELD_REMOVED' | 'FIELD_LOCKED' | 'EXTENSIONS_CHANGED'
  | 'LABEL_CHANGED' | 'NEW_ID' | 'NEW_LABEL_KEY' | 'NEW_LABEL_MISSING' | 'NEW_LABEL_EXISTS' | 'NEW_LABEL_UNUSED' | 'NEW_LABEL_TEXT';
export interface ScreenRefusal { path: string; reason: ScreenRefusalReason; detail?: string }
/** A title of a new section or tab, in every required locale. */
export type NewLabel = { key: string } & Record<string, string>;

/** Field properties the editor may change; every other property must stay as published. */
export const EDITABLE_FIELD_PROPS = ['sectionId', 'order', 'visible'] as const;
/** The id of a new section or tab: short, lower case, so its title key `<object>.section.<id>` is a plain term key. */
export const NEW_ID = /^[a-z][a-z0-9_]{0,40}$/;
export const MAX_LABEL = 200;
export const titleKey = (entity: string, kind: 'section' | 'tab', id: string) => `${entity}.${kind}.${id}`;

const without = (f: Record<string, unknown>) => { const o = { ...f }; for (const k of EDITABLE_FIELD_PROPS) delete o[k]; return canonicalJson(o); };

export interface ScreenEditCheck {
  /** The edited screen as parsed (defaults filled), when it parsed. */
  entry?: ScreenEntry;
  refusals: ScreenRefusal[];
  /** The titles of new sections and tabs that the edit uses, trimmed. */
  labels: NewLabel[];
}

/**
 * `published`: the screen in the published version. `edited`: what the editor sends. `newLabels`: titles of new sections
 * and tabs. `termExists(key)`: whether the published settings already have a text for that key in some locale.
 */
export function checkScreenEdit(published: ScreenEntry, edited: unknown, newLabels: unknown, termExists: (key: string) => boolean): ScreenEditCheck {
  const refusals: ScreenRefusal[] = [];
  const refuse = (path: string, reason: ScreenRefusalReason, detail?: string) => refusals.push({ path, reason, ...(detail ? { detail } : {}) });
  const parsed = screenEntrySchema.safeParse(edited);
  if (!parsed.success) {
    for (const e of parsed.error.issues) refuse(e.path.join('/') || '/', 'SCHEMA', e.message);
    return { refusals, labels: [] };
  }
  const entry = parsed.data, entity = published.screen.entity;
  if (entry.screen.entity !== entity || entry.fields.entity !== published.fields.entity) refuse('screen/entity', 'SCREEN_IDENTITY');
  if (entry.screen.screenKey !== published.screen.screenKey) refuse('screen/screenKey', 'SCREEN_IDENTITY');
  if (canonicalJson(entry.fields.extensionDefinitions) !== canonicalJson(published.fields.extensionDefinitions)) refuse('fields/extensionDefinitions', 'EXTENSIONS_CHANGED');

  const before = new Map(published.fields.fields.map(f => [f.key, f]));
  const seen = new Set<string>();
  for (const f of entry.fields.fields) {
    seen.add(f.key);
    const old = before.get(f.key);
    if (!old) refuse(`fields/fields[${f.key}]`, 'FIELD_ADDED');
    else if (without(f) !== without(old)) refuse(`fields/fields[${f.key}]`, 'FIELD_LOCKED');
  }
  for (const key of before.keys()) if (!seen.has(key)) refuse(`fields/fields[${key}]`, 'FIELD_REMOVED');

  // Sections and tabs: one already published keeps its title key; a new one gets `<entity>.<kind>.<id>` and a new title.
  const wanted = new Map<string, string>();
  const place = (kind: 'section' | 'tab', id: string, key: string, publishedKey: string | undefined, path: string) => {
    if (publishedKey !== undefined) { if (key !== publishedKey) refuse(path, 'LABEL_CHANGED'); return; }
    if (!NEW_ID.test(id)) { refuse(path, 'NEW_ID'); return; }
    if (key !== titleKey(entity, kind, id)) { refuse(path, 'NEW_LABEL_KEY', titleKey(entity, kind, id)); return; }
    wanted.set(key, path);
  };
  const tabsBefore = new Map(published.screen.tabs.map(t => [t.id, t.labelKey]));
  const sectionsBefore = new Map(published.screen.sections.map(s => [s.id, s.titleKey]));
  for (const t of entry.screen.tabs) place('tab', t.id, t.labelKey, tabsBefore.get(t.id), `screen/tabs[${t.id}]/labelKey`);
  for (const s of entry.screen.sections) place('section', s.id, s.titleKey, sectionsBefore.get(s.id), `screen/sections[${s.id}]/titleKey`);

  const labels: NewLabel[] = [];
  const given = Array.isArray(newLabels) ? newLabels : newLabels === undefined ? [] : null;
  if (!given) refuse('newLabels', 'NEW_LABEL_TEXT');
  const byKey = new Map<string, unknown>();
  for (const [i, raw] of (given ?? []).entries()) {
    const key = raw && typeof raw === 'object' ? (raw as { key?: unknown }).key : undefined;
    if (typeof key !== 'string' || byKey.has(key)) { refuse(`newLabels[#${i}]`, 'NEW_LABEL_TEXT'); continue; }
    byKey.set(key, raw);
  }
  for (const [key, path] of wanted) {
    const raw = byKey.get(key) as Record<string, unknown> | undefined;
    if (!raw) { refuse(path, 'NEW_LABEL_MISSING', key); continue; }
    if (termExists(key)) { refuse(path, 'NEW_LABEL_EXISTS', key); continue; }
    const label: NewLabel = { key };
    let ok = true;
    for (const locale of REQUIRED_LOCALES) {
      const text = typeof raw[locale] === 'string' ? (raw[locale] as string).trim() : '';
      if (!text || text.length > MAX_LABEL) { refuse(`newLabels[${key}]/${locale}`, 'NEW_LABEL_TEXT'); ok = false; } else label[locale] = text;
    }
    if (Object.keys(raw).some(k => k !== 'key' && !REQUIRED_LOCALES.includes(k))) { refuse(`newLabels[${key}]`, 'NEW_LABEL_TEXT'); ok = false; }
    if (ok) labels.push(label);
  }
  for (const key of byKey.keys()) if (!wanted.has(key)) refuse(`newLabels[${key}]`, 'NEW_LABEL_UNUSED');
  return { entry, refusals, labels };
}
