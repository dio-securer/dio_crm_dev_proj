// Where a field is used (F8-1, docs/framework/design/F8-fields.md §4): every place in the settings that names the field,
// other than the screens and the list view columns and sorting (the field editor takes the field out of those itself when it
// hides the field). A field with such a use cannot be hidden: row access, the workflow's state field and guards, action
// conditions and steps, approval conditions, admin rules, list view filters, another field's `replacedBy`.
import { analyzeBundle } from '@dio-crm/contracts/metadata';
import type { MetadataBundle } from '@dio-crm/contracts/metadata';
import { STATE_FIELD } from '../records/workflow';

/** Sites the editor removes with the field: a screen's field entry, a list view column or sort entry. */
export const LAYOUT_SITE = /\/screens\[[^\]]*\]\/fields\/fields\[|\/listViews\/views\[[^\]]*\]\/(columns|sort)\[/;

/** Every use of each field of the object that blocks hiding it, as metadata paths. */
export function fieldUses(bundle: MetadataBundle, objectKey: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (field: string, site: string) => { const list = out.get(field) ?? []; if (!list.includes(site)) list.push(site); out.set(field, list); };
  for (const u of analyzeBundle(bundle).uses) if (u.entity === objectKey && !LAYOUT_SITE.test(u.site)) add(u.field, u.site);
  const ob = bundle.objects.find(o => o.object.key === objectKey);
  if (ob?.workflow && ob.object.fields.some(f => f.key === STATE_FIELD)) add(STATE_FIELD, `objects[${objectKey}]/workflow`);
  for (const f of ob?.object.fields ?? []) if (f.deprecated?.replacedBy) add(f.deprecated.replacedBy, `objects[${objectKey}]/object/fields[${f.key}]/deprecated/replacedBy`);
  return out;
}
