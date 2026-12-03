// The version screen (F11-5): every metadata version newest first, the comparison of any two, and going back to a version
// that was published and then replaced (a new version with its files, published with the usual checks). The server decides
// who may do what; going back is shown only to those who may publish.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../api';
import { problemText } from '../screen/StagePanel';
import type { Problem } from '../screen/screen-api';
import { VersionDiff } from './VersionDiff';
import { compareVersions, readVersions, restorable, restoreVersion } from './version-api';
import type { FileDiff, VersionPage, VersionSummary } from './version-api';
import '../screen/screen-editor.css';
import './version-screen.css';

type Message = { ok: boolean; text: string; problems?: Problem[] };
const when = (s: string | undefined) => (s ? s.replace('T', ' ').slice(0, 16) : '');

export function VersionScreen() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const first = useQuery({ queryKey: ['version-screen'], queryFn: () => readVersions(), retry: false });
  const [more, setMore] = useState<VersionPage[]>([]);
  if (first.isPending) return <main role="status">{t('screenEditor.loading')}</main>;
  if (first.error) return <main role="alert">{first.error instanceof ApiError && first.error.statusCode === 403 ? t('screenEditor.denied') : t('screenEditor.error', { code: first.error instanceof ApiError ? first.error.errorCode ?? first.error.statusCode : first.error.message })}</main>;
  const pages = [first.data, ...more];
  const next = pages[pages.length - 1].next;
  return (
    <VersionView page={{ ...first.data, items: pages.flatMap(p => p.items) }}
      more={next === undefined ? undefined : async () => { const p = await readVersions(next); setMore(m => [...m, p]); }}
      compare={async (from, to) => (await compareVersions(from, to)).files}
      restore={async id => { const r = await restoreVersion(id); setMore([]); await client.invalidateQueries({ queryKey: ['version-screen'] }); return r.id; }} />
  );
}

export interface VersionViewProps {
  page: VersionPage;
  more?: () => Promise<void>;
  compare: (from: number, to: number) => Promise<FileDiff[]>;
  restore: (id: number) => Promise<number>;
}

export function VersionView({ page, more, compare, restore }: VersionViewProps) {
  const { t } = useTranslation();
  const ids = page.items.map(v => v.id);
  const [from, setFrom] = useState<number | undefined>(ids[1]);
  const [to, setTo] = useState<number | undefined>(page.publishedId ?? ids[0]);
  const [diff, setDiff] = useState<{ from: number; to: number; files: FileDiff[] }>();
  const [asking, setAsking] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setMessage(undefined);
    try { await work(); } catch (e) {
      const code = e instanceof ApiError ? e.errorCode ?? String(e.statusCode) : (e as Error).message;
      setMessage({ ok: false, text: t(`versionScreen.error_${code}`, { defaultValue: t('screenEditor.error', { code }) }), problems: e instanceof ApiError && Array.isArray(e.details) ? e.details as Problem[] : undefined });
    } finally { setBusy(false); }
  };
  const doCompare = (a: number, b: number) => run(async () => { setDiff({ from: a, to: b, files: await compare(a, b) }); });
  const doRestore = (id: number) => run(async () => { const made = await restore(id); setAsking(undefined); setDiff(undefined); setMessage({ ok: true, text: t('versionScreen.restored', { id, made }) }); });
  const pick = (label: string, value: number | undefined, set: (v: number) => void, key: string) => (
    <label>{label} <select data-version-pick={key} value={value ?? ''} onChange={e => set(Number(e.target.value))}>
      {page.items.map(v => <option key={v.id} value={v.id}>#{v.id} · {t(`versionScreen.status_${v.status}`)}</option>)}
    </select></label>);
  const row = (v: VersionSummary) => (
    <tr key={v.id} data-version-row={v.id} data-published={v.id === page.publishedId}>
      <td>#{v.id}</td>
      <td>{t(`versionScreen.status_${v.status}`)}</td>
      <td>{v.createdBy}</td>
      <td>{when(v.createdAt)}</td>
      <td>{when(v.publishedAt)}</td>
      <td>{v.note ?? ''}</td>
      <td className="screen-editor-buttons">
        {page.publishedId !== undefined && v.id !== page.publishedId && <button type="button" data-version-compare={v.id} disabled={busy} onClick={() => void doCompare(v.id, page.publishedId!)}>{t('versionScreen.compareWithPublished')}</button>}
        {page.canPublish && restorable(v) && (asking === v.id
          ? <><button type="button" data-version-restore-confirm={v.id} disabled={busy} onClick={() => void doRestore(v.id)}>{t('versionScreen.restoreConfirm', { id: v.id })}</button>
            <button type="button" onClick={() => setAsking(undefined)}>{t('common.cancel')}</button></>
          : <button type="button" data-version-restore={v.id} disabled={busy} onClick={() => setAsking(v.id)}>{t('versionScreen.restore')}</button>)}
      </td>
    </tr>);
  return (
    <main className="version-screen screen-editor" data-version-screen>
      <header className="screen-editor-head">
        <h2>{t('versionScreen.title')}</h2>
        <p className="screen-editor-hint">{page.publishedId !== undefined ? t('screenEditor.version', { id: page.publishedId }) : t('versionScreen.nonePublished')}</p>
      </header>
      <p className="screen-editor-hint">{t(page.canPublish ? 'versionScreen.hintPublisher' : 'versionScreen.hint')}</p>
      <div className="screen-editor-buttons" data-version-compare-form>
        {pick(t('versionScreen.from'), from, setFrom, 'from')}
        {pick(t('versionScreen.to'), to, setTo, 'to')}
        <button type="button" disabled={busy || from === undefined || to === undefined} onClick={() => from !== undefined && to !== undefined && void doCompare(from, to)}>{t('versionScreen.compare')}</button>
      </div>
      {message && <div role={message.ok ? 'status' : 'alert'} className={message.ok ? 'screen-editor-ok' : 'screen-editor-issues'}>
        <p>{message.text}</p>
        {message.problems && message.problems.length > 0 && <ul>{message.problems.map((p, i) => <li key={i}>{problemText(p)}</li>)}</ul>}
      </div>}
      {diff && <VersionDiff {...diff} />}
      <table data-version-table>
        <thead><tr><th>{t('versionScreen.id')}</th><th>{t('versionScreen.status')}</th><th>{t('versionScreen.by')}</th><th>{t('versionScreen.at')}</th><th>{t('versionScreen.publishedAt')}</th><th>{t('versionScreen.note')}</th><th /></tr></thead>
        <tbody>{page.items.map(row)}</tbody>
      </table>
      {more && <button type="button" data-version-more disabled={busy} onClick={() => void run(more)}>{t('versionScreen.more')}</button>}
    </main>
  );
}
