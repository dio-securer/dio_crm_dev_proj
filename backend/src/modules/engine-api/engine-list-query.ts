// The list's query from the request (F2-4, F3-4): a list view, one `ref.<field>` condition and a free-text search, each
// only on fields the actor can read. Split from engine-records.ts (F11-2) to keep that file within the size limit.
import { viewReadable } from '@dio-crm/engine';
import type { FieldAccessOf, RuntimeModel } from '@dio-crm/engine';
import type { ListQuery } from '../../database/crm-obj-sql';
import { EngineApiError, REF_PREFIX } from './engine-records';

/** The view named by `view` (its filter, sort and page size) and at most one `ref.<field>=<value>` condition. */
export function listQuery(model: RuntimeModel, objectKey: string, query: Record<string, unknown>, access?: FieldAccessOf): { more: ListQuery; pageSize?: number } {
  const more: ListQuery = {};
  let pageSize: number | undefined;
  if (query.view !== undefined) {
    const view = typeof query.view === 'string' ? model.object(objectKey)?.listViews?.views.find(v => v.key === query.view) : undefined;
    // A view that filters or sorts on a field the actor cannot read would reveal that field through its rows.
    if (!view || !viewReadable(model, objectKey, view.key, access)) throw new EngineApiError(400, 'BAD_VIEW');
    Object.assign(more, { filter: view.filter, sort: view.sort });
    pageSize = view.pageSize;
  }
  const refs = Object.keys(query).filter(k => k.startsWith(REF_PREFIX));
  if (refs.length > 1) throw new EngineApiError(400, 'BAD_FILTER');
  for (const name of refs) {
    const field = model.field(objectKey, name.slice(REF_PREFIX.length)), value = query[name];
    // Only a reference field can be matched this way: it is how a related list asks for "the rows that point at this record".
    if (!field || (access && !access(field.key).read) || field.type !== 'reference' || typeof value !== 'string' || value === '' || value.length > 100) throw new EngineApiError(400, 'BAD_FILTER');
    more.equals = { field: field.key, value };
  }
  // F3-4: free text, matched in the text fields the actor can read (a hidden field is never searched: it would leak).
  if (query.search !== undefined) {
    const text = typeof query.search === 'string' ? query.search.trim() : '';
    if (!text || text.length > 100) throw new EngineApiError(400, 'BAD_SEARCH');
    const fields = (model.object(objectKey)?.object.fields ?? []).filter(f => f.type === 'text' && !f.deprecated && (!access || access(f.key).read)).map(f => f.key);
    more.search = { fields, text };
  }
  return { more, pageSize };
}
