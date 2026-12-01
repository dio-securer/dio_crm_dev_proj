// Stage, publish, roll back and download (F6-4). Staging sends the draft with the published version it was read from; the
// server checks the editor's limits and the load checks. Publish and roll back are shown to those who may (canPublish), and
// the server checks again. Roll back returns every setting to the version published before, not this screen only.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChangedFile, Problem, StageResult } from './screen-api';

export interface StageActions {
  stage: (note: string) => Promise<StageResult>;
  publish: (id: number) => Promise<{ id: number }>;
  rollback: () => Promise<{ id: number }>;
  files: (id: number) => Promise<ChangedFile[]>;
}
export interface StagePanelProps {
  actions: StageActions; canPublish: boolean; changeCount: number;
  /** Called with the problems of a refused stage (empty when it passed), so the board can show them next to each item. */
  onProblems: (problems: Problem[]) => void;
  /** Called after publish or roll back: the published version changed, so the editor must read it again. */
  onPublished: () => void;
}

/** The message for each refused stage code; any other code is shown as an error with its code. */
const REFUSED: Record<string, string> = {
  STALE_BASE: 'screenEditor.stale', INVALID_METADATA: 'screenEditor.invalid', SCREEN_EDIT_NOT_ALLOWED: 'screenEditor.notAllowed',
  RULE_EDIT_NOT_ALLOWED: 'ruleEditor.notAllowed', FIELD_EDIT_NOT_ALLOWED: 'fieldEditor.notAllowed', INCOMPATIBLE: 'fieldEditor.incompatible',
};
export const problemText = (p: Problem) => [p.reason ?? p.code, p.path, p.message ?? p.detail].filter(Boolean).join(' · ');

function download(files: ChangedFile[]) {
  for (const f of files) {
    if (f.content === null) continue;
    const url = URL.createObjectURL(new Blob([f.content], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = f.path.split('/').join('__');
    a.click();
    URL.revokeObjectURL(url);
  }
}

export function StagePanel({ actions, canPublish, changeCount, onProblems, onPublished }: StagePanelProps) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [staged, setStaged] = useState<number | undefined>();
  const [files, setFiles] = useState<ChangedFile[] | undefined>();
  const [message, setMessage] = useState<{ ok: boolean; text: string; problems?: Problem[] } | undefined>();
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { setMessage({ ok: false, text: t('screenEditor.error', { code: (e as { errorCode?: string }).errorCode ?? (e as Error).message }) }); } finally { setBusy(false); }
  };
  const doStage = () => run(async () => {
    const r = await actions.stage(note);
    setFiles(undefined);
    if (r.ok) { setStaged(r.id); onProblems([]); setMessage({ ok: true, text: t('screenEditor.staged', { id: r.id }) }); return; }
    setStaged(undefined); onProblems(r.problems);
    const key = REFUSED[r.code];
    const text = key ? t(key) : t('screenEditor.error', { code: r.code });
    setMessage({ ok: false, text, problems: r.problems });
  });
  const doPublish = (id: number) => run(async () => {
    try { const r = await actions.publish(id); setStaged(undefined); setMessage({ ok: true, text: t('screenEditor.published', { id: r.id }) }); onPublished(); }
    catch (e) { if ((e as { errorCode?: string }).errorCode === 'STALE_BASE') { setStaged(undefined); setMessage({ ok: false, text: t('screenEditor.stale') }); } else throw e; }
  });
  const doRollback = () => run(async () => { const r = await actions.rollback(); setStaged(undefined); setMessage({ ok: true, text: t('screenEditor.rolledBack', { id: r.id }) }); onPublished(); });
  const doFiles = (id: number) => run(async () => { const list = await actions.files(id); setFiles(list); download(list); });

  return (
    <div className="screen-editor-stage" data-screen-editor="stage">
      <label>{t('screenEditor.note')} <input aria-label={t('screenEditor.note')} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="screen-editor-buttons">
        <button type="button" data-screen-stage disabled={busy || changeCount === 0} onClick={() => void doStage()}>{t('screenEditor.stage')}</button>
        {staged !== undefined && <button type="button" data-screen-files disabled={busy} onClick={() => void doFiles(staged)}>{t('screenEditor.download')}</button>}
        {canPublish && staged !== undefined && <button type="button" data-screen-publish disabled={busy} onClick={() => void doPublish(staged)}>{t('screenEditor.publish')}</button>}
        {canPublish && <button type="button" data-screen-rollback disabled={busy} title={t('screenEditor.rollbackHint')} onClick={() => void doRollback()}>{t('screenEditor.rollback')}</button>}
      </div>
      {canPublish && <p className="screen-editor-hint">{t('screenEditor.rollbackHint')}</p>}
      {message && <div role={message.ok ? 'status' : 'alert'} className={message.ok ? 'screen-editor-ok' : 'screen-editor-issues'}>
        <p>{message.text}</p>
        {message.problems && message.problems.length > 0 && <ul>{message.problems.map((p, i) => <li key={i} data-problem={p.reason ?? p.code}>{problemText(p)}</li>)}</ul>}
      </div>}
      {files && <div className="screen-editor-files" data-screen-editor="files">
        <p>{t('screenEditor.filesHint')}</p>
        <ul>{files.map(f => <li key={f.path}><code>{f.path}</code>{f.content === null && ` (${t('screenEditor.fileRemoved')})`}</li>)}</ul>
      </div>}
    </div>
  );
}
