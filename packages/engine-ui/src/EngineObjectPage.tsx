// One object's screens (F2-5): list, detail with related lists, create and edit, chosen by the route. The page loads
// through the EngineClient it is given and moves through the navigate callback; it knows no URL and no fetch.
import { useCallback, useState } from 'react';
import type { UiRelated } from '@dio-crm/engine';
import type { ApprovalRequestView, AvailableActions } from './approval-types';
import type { EngineClient, EngineRoute, EngineUiModel, FieldValue, LookupQuery, Navigate, RecordData } from './types';
import { DetailView } from './DetailView';
import { ListView } from './ListView';
import { RecordForm } from './RecordForm';
import { RelatedList } from './RelatedList';
import { PreviewLoader } from './RelatedPreview';
import { Pending } from './pending';
import { HistoryList } from './HistoryList';
import { ActionPanel } from './ActionPanel';
import { ApprovalPanel } from './ApprovalPanel';
import { FormErrors, NO_ERRORS } from './form-values';
import { columnsOf, viewOf } from './layout';
import { saveRecord } from './save';
import { DuplicateNote } from './OwnerChange';
import { StageBar } from './StageBar';
import { DisplayOptions, errorWithFix, failureOf } from './text';
import { useLoad } from './use-load';
import { FilePanel, showFiles } from './FileList';
import { CommentPanel, showComments } from './CommentList';
import { ErpReturnPanel, showErpReturns } from './ErpReturnList';
import { AccountVisitsPanel, showAccountVisits } from './AccountVisits';
import { LinesPanel } from './LinesEditor';

type Notice = { id: string; duplicates: { key: string[]; count: number }[] };

export interface EngineObjectPageProps { client: EngineClient; objectKey: string; locale: string; route: EngineRoute; navigate: Navigate; display?: DisplayOptions }
/** How many related rows a detail screen asks for per relation. */
export const RELATED_LIMIT = 20;

function ListScreen({ client, model, route, navigate, display }: { client: EngineClient; model: EngineUiModel; route: Extract<EngineRoute, { mode: 'list' }>; navigate: Navigate; display?: DisplayOptions }) {
  const view = viewOf(model, route.view), offset = route.offset ?? 0, search = route.search;
  // F3-4: counts per code of the list's first enum column, when the host can ask for them.
  const countField = client.counts ? columnsOf(model, view).find(c => c.type === 'enum') : undefined;
  const key = `${model.object.key}/${view?.key ?? ''}/${search ?? ''}`;
  const page = useLoad(`${key}/${offset}`, () => client.list(model.object.key, { view: view?.key, offset, ...(search ? { search } : {}) }));
  const counts = useLoad(`${key}/counts/${countField?.key ?? ''}`, async () => (countField && client.counts ? client.counts(model.object.key, countField.key, { view: view?.key, ...(search ? { search } : {}) }) : undefined));
  // F10-5: the owner of the picked rows, when the host can search users and change owners.
  const findUsers = useCallback((text: string) => client.users!(text).then(r => r.items), [client]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ownerChange = client.users && client.changeOwner ? {
    findUsers, picked, toggle, change: (ids: string[], owner: string) => client.changeOwner!(model.object.key, ids, owner),
    onDone: () => { setPicked(new Set()); page.reload(); counts.reload(); },
  } : undefined;
  return <Pending loaded={page} model={model}>{() => page.state === 'ready' && <ListView key={key} model={model} viewKey={view?.key} page={page.data} navigate={navigate} display={display} search={search} ownerChange={ownerChange}
    counts={countField && counts.state === 'ready' && counts.data ? { field: countField, page: counts.data } : undefined} />}</Pending>;
}

function RelatedLoader({ client, locale, parentId, related, navigate, display }: { client: EngineClient; locale: string; parentId: string; related: UiRelated; navigate: Navigate; display?: DisplayOptions }) {
  const loaded = useLoad(`${related.object}/${related.field}/${parentId}/${locale}`, async () => {
    const child = await client.model(related.object, locale);
    return { child, page: await client.list(related.object, { ref: { field: related.field, value: parentId }, limit: RELATED_LIMIT, ...(related.view ? { view: related.view } : {}) }) };
  });
  return <Pending loaded={loaded}>{() => loaded.state === 'ready' && <RelatedList related={related} model={loaded.data.child} rows={loaded.data.page.items} navigate={navigate} display={{ ...display, labels: loaded.data.page.labels }} />}</Pending>;
}

function HistoryLoader({ client, model, id, stamp, display }: { client: EngineClient; model: EngineUiModel; id: string; stamp: string; display?: DisplayOptions }) {
  const loaded = useLoad(`${model.object.key}/${id}/history/${stamp}`, async () => (client.history ? client.history(model.object.key, id) : undefined));
  return <Pending loaded={loaded}>{() => loaded.state === 'ready' && loaded.data ? <HistoryList model={model} changes={loaded.data.changes} display={display} /> : null}</Pending>;
}

/** F11-2: the record picker's search, when the host can look records up by name. */
function useFindRecords(client: EngineClient) {
  const find = useCallback((object: string, query: LookupQuery) => client.lookup!(object, query).then(r => r.items), [client]);
  return client.lookup ? find : undefined;
}

interface ActionState { available?: AvailableActions; approvals: ApprovalRequestView[] }
/** What the detail screen asks besides the record (F4-4, F5-3): the actions that may run now and the record's requests. */
async function actionState(client: EngineClient, objectKey: string, id: string): Promise<ActionState | undefined> {
  if (!client.action) return undefined;
  const available = client.available ? await client.available(objectKey, id) : undefined;
  return { available, approvals: client.approvals ? (await client.approvals(objectKey, id)).items : [] };
}

/** The action buttons, narrowed to what may run now (F4-4), and under them the approval panel (F5-5). */
function ActionArea({ client, model, id, state, onDone, display, open }: { client: EngineClient; model: EngineUiModel; id: string; state: ActionState; onDone: () => void; display?: DisplayOptions; open?: string }) {
  const findRecords = useFindRecords(client);
  return (
    <>
      <ActionPanel key={open ?? ''} initialOpen={open} model={model} available={state.available?.actions} approvalActions={state.available?.approvalActions} ruleOff={state.available?.ruleOff}
        run={(action, inputs) => client.action!(model.object.key, id, action, inputs)} onDone={onDone} findRecords={findRecords} />
      {client.decide && <ApprovalPanel model={model} pending={state.available?.pending} items={state.approvals} decide={client.decide} onDone={onDone} display={display} />}
    </>
  );
}

function DetailScreen({ client, model, locale, id, navigate, display, notice }: { client: EngineClient; model: EngineUiModel; locale: string; id: string; navigate: Navigate; display?: DisplayOptions; notice?: Notice }) {
  const record = useLoad(`${model.object.key}/${id}`, () => client.get(model.object.key, id));
  const stamp = record.state === 'ready' ? String(record.data.values.updated_at ?? '') : '';
  const actions = useLoad(`${model.object.key}/${id}/actions/${stamp}`, () => actionState(client, model.object.key, id));
  const refresh = () => { record.reload(); actions.reload(); };
  // F5-5: while a request is open the record is locked; the edit button is hidden (the server refuses the write anyway).
  // F15-3: a record the user reads only through a read-only rule is locked the same way.
  const readOnly = record.state === 'ready' && record.data.readOnly === true;
  const locked = readOnly || (actions.state === 'ready' && !!actions.data?.available?.pending);
  // F10-4: the current stage's key fields are saved like the form; the record and its actions are read again after.
  const save = async (values: Record<string, FieldValue>) => { const r = await saveRecord(client, model, 'edit', values, id); if (r.ok) refresh(); return r; };
  const findUsers = useCallback((text: string) => client.users!(text).then(r => r.items), [client]);
  const [deleteError, setDeleteError] = useState<string>();
  // F11: shown only when the host can delete and the server says this user may; a refusal (e.g. still referenced) stays on the record.
  const onDelete = client.remove && model.access.delete && !readOnly ? async () => {
    try { await client.remove!(model.object.key, id); navigate({ mode: 'list' }); }
    catch (error) { setDeleteError(errorWithFix(model, failureOf(error).code)); }
  } : undefined;
  // F11-3: the narrow-screen summary previews the first related list that has its own view, and offers the actions that may
  // run now and add a record to it as shortcuts (they open the action's inputs).
  const previewed = model.related.find(r => r.view);
  const [openAction, setOpenAction] = useState<string>();
  const runnable = actions.state === 'ready' ? actions.data?.available?.actions ?? [] : [];
  const quick = previewed ? model.actions.filter(a => runnable.includes(a.key) && a.creates?.includes(previewed.object)).map(a => ({ key: a.key, label: a.label, onClick: () => setOpenAction(a.key) })) : [];
  return (
    <Pending loaded={record} model={model}>
      {() => record.state === 'ready' && (
        <DetailView model={model} record={record.data} navigate={navigate} display={display} editable={!locked} onDelete={onDelete} deleteError={deleteError} quick={quick}
          preview={previewed && { title: previewed.label, body: <PreviewLoader client={client} locale={locale} parentId={record.data.id} related={previewed} navigate={navigate} display={display} /> }}
          top={model.stages && <StageBar key={stamp} model={model} record={record.data} display={display} editable={!locked} save={save} findUsers={client.users ? findUsers : undefined} />}>
          {notice?.id === record.data.id && <DuplicateNote model={model} duplicates={notice.duplicates} />}
          {/* F16-4: a relation edited as a lines table is shown as that table, not also as a related list. */}
          {model.related.filter(r => !model.lines?.some(l => l.object === r.object && l.via === r.field)).map(r => <RelatedLoader key={`${r.object}.${r.field}`} client={client} locale={locale} parentId={record.data.id} related={r} navigate={navigate} display={display} />)}
          {showAccountVisits(client, model) && <AccountVisitsPanel client={client} model={model} id={record.data.id} />}
          {showErpReturns(client, model) && <ErpReturnPanel client={client} model={model} id={record.data.id} navigate={navigate} />}
          {model.lines?.map(l => <LinesPanel key={`${l.object}.${record.data.values.updated_at ?? ''}`} client={client} model={model} record={record.data} def={l} editable={!locked && model.access.edit !== false} display={display} onSaved={refresh} />)}
          {client.action && <Pending loaded={actions} model={model}>{() => actions.state === 'ready' && actions.data && <ActionArea client={client} model={model} id={record.data.id} state={actions.data} onDone={() => { setOpenAction(undefined); refresh(); }} display={display} open={openAction} />}</Pending>}
          {showComments(client, model) && <CommentPanel client={client} model={model} id={record.data.id} />}
          {showFiles(client, model) && <FilePanel client={client} model={model} id={record.data.id} />}
          {client.history && <HistoryLoader client={client} model={model} id={record.data.id} stamp={String(record.data.values.updated_at ?? '')} display={display} />}
        </DetailView>
      )}
    </Pending>
  );
}

function FormScreen({ client, model, mode, record, navigate, onSaved }: { client: EngineClient; model: EngineUiModel; mode: 'create' | 'edit'; record?: RecordData; navigate: Navigate; onSaved?: (saved: RecordData) => void }) {
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);
  const submit = async (values: Record<string, FieldValue>) => {
    // Nothing changed on an edit: there is nothing to send, so go back to the record.
    if (mode === 'edit' && Object.keys(values).length === 0) { navigate({ mode: 'detail', id: record!.id }); return; }
    setBusy(true);
    const result = await saveRecord(client, model, mode, values, record?.id);
    setBusy(false);
    if (result.ok) { onSaved?.(result.record); navigate({ mode: 'detail', id: result.record.id }); } else setErrors(result.errors);
  };
  const findUsers = useCallback((text: string) => client.users!(text).then(r => r.items), [client]);
  const findRecords = useFindRecords(client);
  return <RecordForm model={model} mode={mode} record={record} errors={errors} busy={busy} onSubmit={submit} findUsers={client.users ? findUsers : undefined} findRecords={findRecords}
    onCancel={() => navigate(record ? { mode: 'detail', id: record.id } : { mode: 'list' })} />;
}

function EditScreen({ client, model, id, navigate, onSaved }: { client: EngineClient; model: EngineUiModel; id: string; navigate: Navigate; onSaved: (saved: RecordData) => void }) {
  const record = useLoad(`${model.object.key}/${id}/edit`, () => client.get(model.object.key, id));
  return <Pending loaded={record} model={model}>{() => record.state === 'ready' && <FormScreen client={client} model={model} mode="edit" record={record.data} navigate={navigate} onSaved={onSaved} />}</Pending>;
}

export function EngineObjectPage({ client, objectKey, locale, route, navigate, display }: EngineObjectPageProps) {
  const model = useLoad(`${objectKey}/${locale}`, () => client.model(objectKey, locale));
  // F10-5: the likely duplicates of the record just saved, shown once on its detail screen.
  const [notice, setNotice] = useState<Notice | undefined>();
  const onSaved = (saved: RecordData) => setNotice(saved.duplicates?.length ? { id: saved.id, duplicates: saved.duplicates } : undefined);
  return (
    <div className="engine-ui" lang={locale}>
      <Pending loaded={model}>
        {() => {
          if (model.state !== 'ready') return null;
          const m = model.data;
          if (route.mode === 'list') return <ListScreen client={client} model={m} route={route} navigate={navigate} display={display} />;
          if (route.mode === 'detail') return <DetailScreen key={route.id} client={client} model={m} locale={locale} id={route.id} navigate={navigate} display={display} notice={notice} />;
          if (route.mode === 'create') return <FormScreen client={client} model={m} mode="create" navigate={navigate} onSaved={onSaved} />;
          return <EditScreen key={route.id} client={client} model={m} id={route.id} navigate={navigate} onSaved={onSaved} />;
        }}
      </Pending>
    </div>
  );
}
