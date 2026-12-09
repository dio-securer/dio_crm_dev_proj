// The file section of a record's detail screen (F14-6, docs/framework/design/F14-definition.md "화면"). FileList draws
// (no hooks, so tests can walk it); FilePanel loads and acts through the host's optional client methods. The server
// checks every permission again; the buttons only follow what it answered.
import { useCallback, useState } from 'react';
import type { EngineClient, EngineUiModel, FileEvent, FileItem, FilePage } from './types';
import { errorText, failureOf, textOf } from './text';
import { useLoad } from './use-load';

const T = { title: 'engine.files.title', upload: 'engine.files.upload', download: 'engine.files.download', remove: 'engine.files.delete',
  confirm: 'engine.files.deleteConfirm', yes: 'engine.action.deleteYes', cancel: 'engine.action.cancel', empty: 'engine.files.empty',
  events: 'engine.files.events', uploading: 'engine.files.uploading', event: 'engine.files.event.' } as const;
const when = (at: string) => at.replace('T', ' ').slice(0, 16);
export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
/** The section shows when the host can list files and the object takes them (an object switched off still lists in FilePanel). */
export const showFiles = (client: Pick<EngineClient, 'files'>, model: Pick<EngineUiModel, 'files'>): boolean => Boolean(client.files && model.files?.enabled);

export interface FileListProps {
  model: EngineUiModel; page: FilePage; events?: FileEvent[]; confirm?: string; busy?: boolean; failures?: { name: string; code: string }[];
  onPick(files: File[]): void; onDownload(file: FileItem): void; onAsk(id: string): void; onCancel(): void; onDelete(id: string): void; onEvents?(): void;
}

export function FileList({ model, page, events, confirm, busy, failures = [], onPick, onDownload, onAsk, onCancel, onDelete, onEvents }: FileListProps) {
  const t = (k: string) => textOf(model, k);
  const accept = (page.accept ?? []).map(e => `.${e}`).join(',');
  return (
    <section className="engine-section engine-files" data-engine="files">
      <h2>{t(T.title)} <span className="engine-count">{page.items.length}</span></h2>
      {page.canUpload && (
        <label className="engine-button" data-file-upload="true">
          {busy ? t(T.uploading) : t(T.upload)}
          <input type="file" multiple accept={accept} disabled={busy} hidden
            onChange={e => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ''; if (picked.length) onPick(picked); }} />
        </label>
      )}
      {failures.length > 0 && <ul className="engine-errors" role="alert">{failures.map((f, i) => <li key={i}>{f.name}: {errorText(model, f.code)}</li>)}</ul>}
      {page.items.length === 0 ? <p className="engine-empty">{t(T.empty)}</p> : (
        <ul className="engine-file-list">
          {page.items.map(f => (
            <li key={f.id} data-file={f.id} className="engine-file">
              <span className="engine-file-name">{f.name}</span>
              <span className="engine-file-meta">{fileSize(f.size)} · {f.uploadedBy} · {when(f.uploadedAt)}</span>
              <button type="button" className="engine-link" data-file-download={f.id} onClick={() => onDownload(f)}>{t(T.download)}</button>
              {f.canDelete && <button type="button" className="engine-link" data-file-delete={f.id} onClick={() => onAsk(f.id)}>{t(T.remove)}</button>}
              {confirm === f.id && (
                <span className="engine-confirm" role="alertdialog" data-file-confirm={f.id}>
                  {t(T.confirm)}
                  <button type="button" className="engine-button engine-danger" data-file-delete-yes={f.id} onClick={() => onDelete(f.id)}>{t(T.yes)}</button>
                  <button type="button" className="engine-button" onClick={onCancel}>{t(T.cancel)}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {events ? (
        <ul className="engine-file-events" data-file-events="true">
          {events.map((e, i) => <li key={i}>{when(e.at)} · {e.by} · {t(`${T.event}${e.kind}`)} · {e.name}</li>)}
        </ul>
      ) : onEvents && page.canUpload && <button type="button" className="engine-link" onClick={onEvents}>{t(T.events)}</button>}
    </section>
  );
}

export function FilePanel({ client, model, id }: { client: EngineClient; model: EngineUiModel; id: string }) {
  const object = model.object.key;
  const [stamp, setStamp] = useState(0);
  const loaded = useLoad(`files/${object}/${id}/${stamp}`, () => client.files!(object, id));
  const [busy, setBusy] = useState(false), [confirm, setConfirm] = useState<string>();
  const [failures, setFailures] = useState<{ name: string; code: string }[]>([]), [events, setEvents] = useState<FileEvent[]>();
  const fail = (name: string, error: unknown) => setFailures(list => [...list, { name, code: failureOf(error).code }]);
  const onPick = useCallback(async (files: File[]) => {
    setBusy(true); setFailures([]);
    for (const f of files) { try { await client.uploadFile!(object, id, f); } catch (error) { fail(f.name, error); } }
    setBusy(false); setStamp(s => s + 1);
  }, [client, object, id]);
  if (loaded.state !== 'ready' || !loaded.data) return null;
  return (
    <FileList model={model} page={{ ...loaded.data, canUpload: loaded.data.canUpload && Boolean(client.uploadFile) }} events={events} confirm={confirm} busy={busy}
      failures={failures} onPick={onPick} onAsk={setConfirm} onCancel={() => setConfirm(undefined)}
      onDownload={f => { client.downloadFile?.(object, id, f).catch(error => fail(f.name, error)); }}
      onDelete={async fileId => { setConfirm(undefined); try { await client.removeFile!(object, id, fileId); } catch (error) { fail('', error); } setStamp(s => s + 1); }}
      onEvents={client.fileEvents ? () => { client.fileEvents!(object, id).then(r => setEvents(r.items)).catch(error => fail('', error)); } : undefined} />
  );
}
