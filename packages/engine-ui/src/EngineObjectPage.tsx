// One object's screens (F2-5): list, detail with related lists, create and edit, chosen by the route. The page loads
// through the EngineClient it is given and moves through the navigate callback; it knows no URL and no fetch.
import { ReactNode, useState } from 'react';
import type { UiRelated } from '@dio-crm/engine';
import type { ApprovalRequestView, AvailableActions } from './approval-types';
import type { EngineClient, EngineRoute, EngineUiModel, Failure, FieldValue, Navigate, RecordData } from './types';
import { DetailView } from './DetailView';
import { ListView } from './ListView';
import { RecordForm } from './RecordForm';
import { RelatedList } from './RelatedList';
import { HistoryList } from './HistoryList';
import { ActionPanel } from './ActionPanel';
import { ApprovalPanel } from './ApprovalPanel';
import { FormErrors, NO_ERRORS } from './form-values';
import { columnsOf, viewOf } from './layout';
import { saveRecord } from './save';
import { DisplayOptions, TEXT, errorText, failureOf, textOf } from './text';
import { Loaded, useLoad } from './use-load';

export interface EngineObjectPageProps { client: EngineClient; objectKey: string; locale: string; route: EngineRoute; navigate: Navigate; display?: DisplayOptions }
/** How many related rows a detail screen asks for per relation. */
export const RELATED_LIMIT = 20;

/** Loading and failure states. Before the model has arrived there are no texts yet, so a failure shows its code. */
function Pending({ loaded, model, children }: { loaded: Loaded<unknown> & { reload: () => void }; model?: EngineUiModel; children: () => ReactNode }) {
  if (loaded.state === 'loading') return <p className="engine-status" role="status" aria-busy="true">{model ? textOf(model, TEXT.loading) : ''}</p>;
  if (loaded.state === 'failed') return <FailureNote failure={loaded.failure} model={model} retry={loaded.reload} />;
  return <>{children()}</>;
}
function FailureNote({ failure, model, retry }: { failure: Failure; model?: EngineUiModel; retry: () => void }) {
  return (
    <div className="engine-banner" role="alert" data-error={failure.code}>
      <p>{model ? errorText(model, failure.code) : failure.code}</p>
      {model && <button type="button" className="engine-button" onClick={retry}>{textOf(model, TEXT.retry)}</button>}
    </div>
  );
}

function ListScreen({ client, model, route, navigate, display }: { client: EngineClient; model: EngineUiModel; route: Extract<EngineRoute, { mode: 'list' }>; navigate: Navigate; display?: DisplayOptions }) {
  const view = viewOf(model, route.view), offset = route.offset ?? 0, search = route.search;
  // F3-4: counts per code of the list's first enum column, when the host can ask for them.
  const countField = client.counts ? columnsOf(model, view).find(c => c.type === 'enum') : undefined;
  const key = `${model.object.key}/${view?.key ?? ''}/${search ?? ''}`;
  const page = useLoad(`${key}/${offset}`, () => client.list(model.object.key, { view: view?.key, offset, ...(search ? { search } : {}) }));
  const counts = useLoad(`${key}/counts/${countField?.key ?? ''}`, async () => (countField && client.counts ? client.counts(model.object.key, countField.key, { view: view?.key, ...(search ? { search } : {}) }) : undefined));
  return <Pending loaded={page} model={model}>{() => page.state === 'ready' && <ListView key={key} model={model} viewKey={view?.key} page={page.data} navigate={navigate} display={display} search={search}
    counts={countField && counts.state === 'ready' && counts.data ? { field: countField, page: counts.data } : undefined} />}</Pending>;
}

function RelatedLoader({ client, locale, parentId, related, navigate, display }: { client: EngineClient; locale: string; parentId: string; related: UiRelated; navigate: Navigate; display?: DisplayOptions }) {
  const loaded = useLoad(`${related.object}/${related.field}/${parentId}/${locale}`, async () => {
    const child = await client.model(related.object, locale);
    return { child, page: await client.list(related.object, { ref: { field: related.field, value: parentId }, limit: RELATED_LIMIT }) };
  });
  return <Pending loaded={loaded}>{() => loaded.state === 'ready' && <RelatedList related={related} model={loaded.data.child} rows={loaded.data.page.items} navigate={navigate} display={display} />}</Pending>;
}

function HistoryLoader({ client, model, id, stamp, display }: { client: EngineClient; model: EngineUiModel; id: string; stamp: string; display?: DisplayOptions }) {
  const loaded = useLoad(`${model.object.key}/${id}/history/${stamp}`, async () => (client.history ? client.history(model.object.key, id) : undefined));
  return <Pending loaded={loaded}>{() => loaded.state === 'ready' && loaded.data ? <HistoryList model={model} changes={loaded.data.changes} display={display} /> : null}</Pending>;
}

interface ActionState { available?: AvailableActions; approvals: ApprovalRequestView[] }
/** What the detail screen asks besides the record (F4-4, F5-3): the actions that may run now and the record's requests. */
async function actionState(client: EngineClient, objectKey: string, id: string): Promise<ActionState | undefined> {
  if (!client.action) return undefined;
  const available = client.available ? await client.available(objectKey, id) : undefined;
  return { available, approvals: client.approvals ? (await client.approvals(objectKey, id)).items : [] };
}

/** The action buttons, narrowed to what may run now (F4-4), and under them the approval panel (F5-5). */
function ActionArea({ client, model, id, state, onDone, display }: { client: EngineClient; model: EngineUiModel; id: string; state: ActionState; onDone: () => void; display?: DisplayOptions }) {
  return (
    <>
      <ActionPanel model={model} available={state.available?.actions} approvalActions={state.available?.approvalActions} ruleOff={state.available?.ruleOff}
        run={(action, inputs) => client.action!(model.object.key, id, action, inputs)} onDone={onDone} />
      {client.decide && <ApprovalPanel model={model} pending={state.available?.pending} items={state.approvals} decide={client.decide} onDone={onDone} display={display} />}
    </>
  );
}

function DetailScreen({ client, model, locale, id, navigate, display }: { client: EngineClient; model: EngineUiModel; locale: string; id: string; navigate: Navigate; display?: DisplayOptions }) {
  const record = useLoad(`${model.object.key}/${id}`, () => client.get(model.object.key, id));
  const stamp = record.state === 'ready' ? String(record.data.values.updated_at ?? '') : '';
  const actions = useLoad(`${model.object.key}/${id}/actions/${stamp}`, () => actionState(client, model.object.key, id));
  const refresh = () => { record.reload(); actions.reload(); };
  // F5-5: while a request is open the record is locked; the edit button is hidden (the server refuses the write anyway).
  const locked = actions.state === 'ready' && !!actions.data?.available?.pending;
  const [deleteError, setDeleteError] = useState<string>();
  // F11: shown only when the host can delete and the server says this user may; a refusal (e.g. still referenced) stays on the record.
  const onDelete = client.remove && model.access.delete ? async () => {
    try { await client.remove!(model.object.key, id); navigate({ mode: 'list' }); }
    catch (error) { setDeleteError(errorText(model, failureOf(error).code)); }
  } : undefined;
  return (
    <Pending loaded={record} model={model}>
      {() => record.state === 'ready' && (
        <DetailView model={model} record={record.data} navigate={navigate} display={display} editable={!locked} onDelete={onDelete} deleteError={deleteError}>
          {model.related.map(r => <RelatedLoader key={`${r.object}.${r.field}`} client={client} locale={locale} parentId={record.data.id} related={r} navigate={navigate} display={display} />)}
          {client.action && <Pending loaded={actions} model={model}>{() => actions.state === 'ready' && actions.data && <ActionArea client={client} model={model} id={record.data.id} state={actions.data} onDone={refresh} display={display} />}</Pending>}
          {client.history && <HistoryLoader client={client} model={model} id={record.data.id} stamp={String(record.data.values.updated_at ?? '')} display={display} />}
        </DetailView>
      )}
    </Pending>
  );
}

function FormScreen({ client, model, mode, record, navigate }: { client: EngineClient; model: EngineUiModel; mode: 'create' | 'edit'; record?: RecordData; navigate: Navigate }) {
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);
  const submit = async (values: Record<string, FieldValue>) => {
    // Nothing changed on an edit: there is nothing to send, so go back to the record.
    if (mode === 'edit' && Object.keys(values).length === 0) { navigate({ mode: 'detail', id: record!.id }); return; }
    setBusy(true);
    const result = await saveRecord(client, model, mode, values, record?.id);
    setBusy(false);
    if (result.ok) navigate({ mode: 'detail', id: result.record.id }); else setErrors(result.errors);
  };
  return <RecordForm model={model} mode={mode} record={record} errors={errors} busy={busy} onSubmit={submit}
    onCancel={() => navigate(record ? { mode: 'detail', id: record.id } : { mode: 'list' })} />;
}

function EditScreen({ client, model, id, navigate }: { client: EngineClient; model: EngineUiModel; id: string; navigate: Navigate }) {
  const record = useLoad(`${model.object.key}/${id}/edit`, () => client.get(model.object.key, id));
  return <Pending loaded={record} model={model}>{() => record.state === 'ready' && <FormScreen client={client} model={model} mode="edit" record={record.data} navigate={navigate} />}</Pending>;
}

export function EngineObjectPage({ client, objectKey, locale, route, navigate, display }: EngineObjectPageProps) {
  const model = useLoad(`${objectKey}/${locale}`, () => client.model(objectKey, locale));
  return (
    <div className="engine-ui" lang={locale}>
      <Pending loaded={model}>
        {() => {
          if (model.state !== 'ready') return null;
          const m = model.data;
          if (route.mode === 'list') return <ListScreen client={client} model={m} route={route} navigate={navigate} display={display} />;
          if (route.mode === 'detail') return <DetailScreen key={route.id} client={client} model={m} locale={locale} id={route.id} navigate={navigate} display={display} />;
          if (route.mode === 'create') return <FormScreen client={client} model={m} mode="create" navigate={navigate} />;
          return <EditScreen key={route.id} client={client} model={m} id={route.id} navigate={navigate} />;
        }}
      </Pending>
    </div>
  );
}
