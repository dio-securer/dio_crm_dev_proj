// What the narrow-screen layout (F10-9, docs/framework/design/F10-lead.md §8-2) shows of a record, read from the model only:
// the phone to call, the badge, the lines of a card, the owner and the basic information of the summary. No object names.
import type { EngineUiModel, FieldValue, UiField } from './types';
import type { PlacedTab } from './layout';

/** A phone number that is safe in a tel: link. */
const DIALABLE = /^[+\d\s().-]{3,30}$/;

/** The first phone-format field with a number that can be dialled (screen order of `fields`). */
export function phoneOf(fields: readonly UiField[], values: Readonly<Record<string, FieldValue>>): string | undefined {
  for (const f of fields) {
    if (f.format !== 'phone') continue;
    const v = values[f.key];
    if (typeof v === 'string' && DIALABLE.test(v.trim())) return v.trim();
  }
  return undefined;
}

/** The badge of a record: the workflow state, or else the first choice column after the title. */
export function badgeOf(model: EngineUiModel, columns: readonly UiField[]): UiField | undefined {
  const state = model.stages ? columns.find(c => c.key === model.stages!.field) ?? model.fields.find(f => f.key === model.stages!.field) : undefined;
  return state ?? columns.slice(1).find(c => c.type === 'enum');
}

/** A card: the first column as title, the badge, and the next three other columns as lines. */
export function cardOf(model: EngineUiModel, columns: readonly UiField[]): { title?: UiField; badge?: UiField; lines: UiField[] } {
  const [title] = columns, badge = badgeOf(model, columns);
  return { title, badge, lines: columns.filter(c => c !== title && c.key !== badge?.key).slice(0, 3) };
}

/** The owner shown under the title: the first user-format field of the screen. */
export const ownerOf = (tabs: readonly PlacedTab[]): UiField | undefined =>
  tabs.flatMap(t => t.sections).flatMap(s => s.fields).map(f => f.field).find(f => f.format === 'user');

/** The summary's basic information: the first section's filled fields, without the title, the badge and system fields (at most 6). */
export function basicOf(tabs: readonly PlacedTab[], values: Readonly<Record<string, FieldValue>>, skip: readonly string[]): { label: string; field: UiField }[] {
  const first = tabs[0]?.sections[0]?.fields ?? [];
  return first.filter(p => !p.field.system && !skip.includes(p.field.key) && values[p.field.key] !== null && values[p.field.key] !== undefined && values[p.field.key] !== '')
    .slice(0, 6).map(p => ({ label: p.screen.label, field: p.field }));
}
