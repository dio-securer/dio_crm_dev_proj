// Old free text -> engine codes (F10-6, docs/framework/design/F10-lead.md §7): the old lead kept choices as text, the engine
// keeps codes. A text that is a code, or the label of one in any language (case and spaces ignored), becomes that code; a
// linked choice (`dependsOn`) looks only among the codes under the value above. A text that matches nothing is not lost:
// it goes to the column's fallback field (and the fallback code, if any) and the row gets a CODE_UNMATCHED note.
import type { RuntimeModel } from '../model';
import type { MigrationMap, MigrationNoteCode } from './map';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

function codeOf(model: RuntimeModel, group: string, text: string, parent: unknown): string | undefined {
  const locales = [...new Set((model.bundle.terms?.translations ?? []).map(t => t.locale))];
  const wanted = norm(text);
  const values = model.codeValues(group).filter(c => parent === undefined || c.parent === parent);
  return values.find(c => norm(c.code) === wanted)?.code
    ?? values.find(c => locales.some(l => { const label = model.term(c.labelKey, l); return label !== undefined && norm(label) === wanted; }))?.code;
}

/** Turns the `code` columns of mapped values into codes, in place. Returns the notes. */
export function resolveCodes(model: RuntimeModel, map: MigrationMap, values: Record<string, unknown>): MigrationNoteCode[] {
  const notes: MigrationNoteCode[] = [];
  for (const c of map.columns) {
    if (c.convert !== 'code' || typeof values[c.field] !== 'string') continue;
    const field = model.field(map.object, c.field);
    if (!field?.enumCodeGroup) continue;
    const text = values[c.field] as string;
    const parent = field.dependsOn ? values[field.dependsOn] ?? null : undefined;
    const code = codeOf(model, field.enumCodeGroup, text, parent);
    if (code) { values[c.field] = code; continue; }
    values[c.field] = c.fallback?.code ?? null;
    if (c.fallback?.field) {
      const before = typeof values[c.fallback.field] === 'string' ? (values[c.fallback.field] as string) : '';
      values[c.fallback.field] = before ? `${before}\n${c.field}: ${text}` : (c.fallback.code ? text : `${c.field}: ${text}`);
    }
    notes.push(`CODE_UNMATCHED ${c.field}`);
  }
  return notes;
}
