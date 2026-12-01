// My approval box (F5-5, route /engine/approvals): two tabs, what waits for my decision and what I asked. Columns: object,
// record (opens its detail screen, where the decision is made), action, requester, requested at, status. Texts and the
// object and action names come from the inbox texts; the rows only from the API, which already hides what I cannot read.
import { useState } from 'react';
import type { ApprovalBox, ApprovalRequestView, InboxClient, InboxTexts, OpenRecord, Paged } from './approval-types';
import { APPROVAL_TEXT as A, personText, say, statusText, timeText } from './approval-text';
import type { DisplayOptions } from './text';
import { TEXT, errorText } from './text';
import { useLoad } from './use-load';

export const BOX_PAGE = 20;

export interface ApprovalBoxTableProps { texts: InboxTexts; page: Paged<ApprovalRequestView>; open: OpenRecord; display?: DisplayOptions }

/** One page of a box as a table (no loading of its own, so it renders as it is given). */
export function ApprovalBoxTable({ texts, page, open, display }: ApprovalBoxTableProps) {
  const t = (key: string) => say(texts, key);
  if (!page.items.length) return <p className="engine-empty">{t(A.empty)}</p>;
  return (
    <div className="engine-table-wrap">
      <table className="engine-table" data-engine="approval-box">
        <thead><tr>{[A.object, A.record, A.action, A.requester, A.requestedAt, A.status].map(k => <th key={k} scope="col">{t(k)}</th>)}</tr></thead>
        <tbody>
          {page.items.map(r => {
            const labels = texts.objects[r.objectKey];
            return (
              <tr key={r.id} data-request-id={r.id} data-status={r.status}>
                <td>{labels?.label ?? r.objectKey}</td>
                <td><button type="button" className="engine-link" data-open={`${r.objectKey}/${r.recordId}`} onClick={() => open(r.objectKey, r.recordId)}>#{r.recordId}</button></td>
                <td>{labels?.actions[r.actionKey] ?? r.actionKey}</td>
                <td>{personText(r.requester, r.requesterName)}</td>
                <td>{timeText(texts.locale, r.requestedAt, display)}</td>
                <td>{statusText(texts, r.status)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export interface ApprovalInboxProps { client: InboxClient; locale: string; open: OpenRecord; display?: DisplayOptions; initialBox?: ApprovalBox }

export function ApprovalInbox({ client, locale, open, display, initialBox = 'todo' }: ApprovalInboxProps) {
  const [box, setBox] = useState<ApprovalBox>(initialBox);
  const [offset, setOffset] = useState(0);
  const texts = useLoad(`inbox/${locale}`, () => client.texts(locale));
  const page = useLoad(`box/${box}/${offset}`, () => client.box(box, offset));
  if (texts.state !== 'ready') return <p className="engine-status" role={texts.state === 'failed' ? 'alert' : 'status'}>{texts.state === 'failed' ? texts.failure.code : ''}</p>;
  const tx = texts.data, t = (key: string) => say(tx, key);
  const choose = (next: ApprovalBox) => { setBox(next); setOffset(0); };
  return (
    <div className="engine-ui" lang={locale}>
      <section className="engine-page" data-engine="approval-inbox">
        <header className="engine-header"><h1>{t(A.inbox)}</h1></header>
        <div className="engine-tabs" role="tablist">
          {(['todo', 'mine'] as const).map(k => <button key={k} type="button" role="tab" className="engine-tab" data-box={k} aria-selected={box === k} onClick={() => choose(k)}>{t(k === 'todo' ? A.todo : A.mine)}</button>)}
        </div>
        {page.state === 'loading' && <p className="engine-status" role="status" aria-busy="true">{t(TEXT.loading)}</p>}
        {page.state === 'failed' && <div className="engine-banner" role="alert"><p>{errorText(tx, page.failure.code)}</p><button type="button" className="engine-button" onClick={page.reload}>{t(TEXT.retry)}</button></div>}
        {page.state === 'ready' && (
          <>
            <ApprovalBoxTable texts={tx} page={page.data} open={open} display={display} />
            <div className="engine-pager">
              <button type="button" className="engine-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - BOX_PAGE))}>{t(TEXT.prev)}</button>
              <button type="button" className="engine-button" disabled={page.data.items.length < page.data.limit} onClick={() => setOffset(offset + page.data.limit)}>{t(TEXT.next)}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
