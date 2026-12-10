// The comment section of a record's detail screen (F15-2). CommentList draws (no hooks, so tests can walk it);
// CommentPanel loads and acts through the host's optional client methods. Comments are added, never edited; the writer
// hides their own. The server checks every permission again; the buttons only follow what it answered.
import { useState } from 'react';
import type { CommentItem, CommentPage, EngineClient, EngineUiModel } from './types';
import { errorText, failureOf, textOf } from './text';
import { useLoad } from './use-load';

const T = { title: 'engine.comments.title', empty: 'engine.comments.empty', placeholder: 'engine.comments.placeholder', add: 'engine.comments.add',
  remove: 'engine.comments.delete', confirm: 'engine.comments.deleteConfirm', yes: 'engine.action.deleteYes', cancel: 'engine.action.cancel' } as const;
const when = (at: string) => at.replace('T', ' ').slice(0, 16);
/** The section shows when the host can list comments and the object takes them. */
export const showComments = (client: Pick<EngineClient, 'comments'>, model: Pick<EngineUiModel, 'comments'>): boolean => Boolean(client.comments && model.comments?.enabled);

export interface CommentListProps {
  model: EngineUiModel; page: CommentPage; draft: string; busy?: boolean; confirm?: string; error?: string; name?(user: string): string;
  onDraft(text: string): void; onAdd(): void; onAsk(id: string): void; onCancel(): void; onDelete(id: string): void;
}

export function CommentList({ model, page, draft, busy, confirm, error, name = u => u, onDraft, onAdd, onAsk, onCancel, onDelete }: CommentListProps) {
  const t = (k: string) => textOf(model, k);
  const ready = draft.trim().length > 0 && draft.trim().length <= page.max && !busy;
  return (
    <section className="engine-section engine-comments" data-engine="comments">
      <h2>{t(T.title)} <span className="engine-count">{page.items.length}</span></h2>
      {page.items.length === 0 ? <p className="engine-empty">{t(T.empty)}</p> : (
        <ol className="engine-comment-list">
          {page.items.map((c: CommentItem) => (
            <li key={c.id} data-comment={c.id} className="engine-comment">
              <span className="engine-comment-meta">{name(c.createdBy)} · {when(c.createdAt)}</span>
              {c.canDelete && <button type="button" className="engine-link" data-comment-delete={c.id} onClick={() => onAsk(c.id)}>{t(T.remove)}</button>}
              <p className="engine-comment-body">{c.body}</p>
              {confirm === c.id && (
                <span className="engine-confirm" role="alertdialog" data-comment-confirm={c.id}>
                  {t(T.confirm)}
                  <button type="button" className="engine-button engine-danger" data-comment-delete-yes={c.id} onClick={() => onDelete(c.id)}>{t(T.yes)}</button>
                  <button type="button" className="engine-button" onClick={onCancel}>{t(T.cancel)}</button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {error && <p className="engine-errors" role="alert">{error}</p>}
      {page.canAdd && (
        <form className="engine-comment-form" onSubmit={e => { e.preventDefault(); if (ready) onAdd(); }}>
          <textarea data-comment-input="true" value={draft} maxLength={page.max} rows={2} placeholder={t(T.placeholder)} aria-label={t(T.placeholder)}
            onChange={e => onDraft(e.currentTarget.value)} />
          <button type="submit" className="engine-button engine-primary" data-comment-add="true" disabled={!ready}>{t(T.add)}</button>
        </form>
      )}
    </section>
  );
}

export function CommentPanel({ client, model, id }: { client: EngineClient; model: EngineUiModel; id: string }) {
  const object = model.object.key;
  const [stamp, setStamp] = useState(0);
  const loaded = useLoad(`comments/${object}/${id}/${stamp}`, () => client.comments!(object, id));
  const [draft, setDraft] = useState(''), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState<string>(), [error, setError] = useState<string>();
  const fail = (e: unknown) => setError(errorText(model, failureOf(e).code));
  if (loaded.state !== 'ready' || !loaded.data) return null;
  return (
    <CommentList model={model} page={{ ...loaded.data, canAdd: loaded.data.canAdd && Boolean(client.addComment) }} draft={draft} busy={busy} confirm={confirm} error={error}
      onDraft={setDraft} onAsk={setConfirm} onCancel={() => setConfirm(undefined)}
      onAdd={async () => {
        setBusy(true); setError(undefined);
        try { await client.addComment!(object, id, draft.trim()); setDraft(''); setStamp(s => s + 1); } catch (e) { fail(e); }
        setBusy(false);
      }}
      onDelete={async commentId => {
        setConfirm(undefined); setError(undefined);
        try { await client.removeComment!(object, id, commentId); } catch (e) { fail(e); }
        setStamp(s => s + 1);
      }} />
  );
}
