// The narrow-screen summary's preview of a related list (F11-3): the first rows of the child records that point at the record,
// in the order of the child's `related` view, drawn as cards. The full list stays under "related".
import type { UiRelated } from '@dio-crm/engine';
import type { EngineClient, EngineUiModel, Navigate, RecordData } from './types';
import { Pending } from './pending';
import { useLoad } from './use-load';
import { RecordCards } from './RecordCards';
import { columnsOf, viewOf } from './layout';
import { DisplayOptions, TEXT, textOf } from './text';

/** How many rows the summary previews. */
export const PREVIEW_LIMIT = 3;

export function RelatedPreview({ related, model, rows, navigate, display }: { related: UiRelated; model: EngineUiModel; rows: RecordData[]; navigate: Navigate; display?: DisplayOptions }) {
  const columns = columnsOf(model, viewOf(model, related.view), related.field);
  return (
    <div className="engine-m-preview" data-related-preview={related.object}>
      {rows.length === 0
        ? <p className="engine-empty">{textOf(model, TEXT.relatedEmpty)}</p>
        : <RecordCards model={model} columns={columns} rows={rows.slice(0, PREVIEW_LIMIT)} onOpen={id => navigate({ mode: 'detail', id }, related.object)} display={display} />}
    </div>
  );
}

/** F11-3: the first rows of a related list for the narrow-screen summary (a list with its own view only). */
export function PreviewLoader({ client, locale, parentId, related, navigate, display }: { client: EngineClient; locale: string; parentId: string; related: UiRelated; navigate: Navigate; display?: DisplayOptions }) {
  const loaded = useLoad(`${related.object}/${related.field}/${parentId}/${locale}/preview`, async () => {
    const child = await client.model(related.object, locale);
    return { child, page: await client.list(related.object, { ref: { field: related.field, value: parentId }, limit: PREVIEW_LIMIT, view: related.view }) };
  });
  return <Pending loaded={loaded}>{() => loaded.state === 'ready' && <RelatedPreview related={related} model={loaded.data.child} rows={loaded.data.page.items} navigate={navigate} display={{ ...display, labels: loaded.data.page.labels }} />}</Pending>;
}
