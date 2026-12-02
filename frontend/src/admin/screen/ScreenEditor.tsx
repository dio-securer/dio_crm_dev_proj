// The screen drag editor (F6-3, docs/framework/design/F6-screen-editor.md): moves fields, sections and tabs of one screen
// by dragging or with buttons, previews the result as the engine's own detail view, and stages it. Only placement changes;
// required and read-only stay settings-file work. Hiding a field changes the screen only: the API still serves it.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailView } from '@dio-crm/engine-ui';
import { addSection, addTab, changes, pushHistory, redo, startDraft, startHistory, tabsOf, undo } from './screen-model';
import type { Draft } from './screen-model';
import { previewModel, previewRecord } from './preview-model';
import type { Problem, ScreenEditorModel } from './screen-api';
import { ScreenBoard } from './ScreenBoard';
import { StagePanel, problemText } from './StagePanel';
import type { StageActions } from './StagePanel';
import { TitleForm } from './TitleForm';
import './screen-editor.css';

export interface ScreenEditorProps {
  model: ScreenEditorModel;
  actions: Omit<StageActions, 'stage'> & { stage: (draft: Draft, note: string) => ReturnType<StageActions['stage']> };
  /** Opens another screen of the object; the editor asks first when there are unstaged changes. */
  open: (screen: string) => void;
  /** The published version changed (publish, roll back): read the screen again. */
  reload: () => void;
}

export function ScreenEditor({ model, actions, open, reload }: ScreenEditorProps) {
  const { t } = useTranslation();
  const [history, setHistory] = useState(() => startHistory(startDraft(model.entry)));
  const [activeTab, setActiveTab] = useState('');
  const [problems, setProblems] = useState<Problem[]>([]);
  const [leaving, setLeaving] = useState<string | undefined>();
  const draft = history.present;
  const changed = useMemo(() => changes(model.entry, draft), [model.entry, draft]);
  const count = changed.fields.length + changed.sections.length + changed.tabs.length;
  const tab = tabsOf(draft).find(x => x.id === activeTab)?.id ?? tabsOf(draft)[0]?.id ?? '';
  const edit = (next: Draft | undefined) => { if (next) setHistory(h => pushHistory(h, next)); };
  const problemsAt = (path: string) => problems.filter(p => p.path === path || p.path.startsWith(`${path}/`) || p.path.includes(`/${path}`)).map(problemText);

  useEffect(() => {
    if (!count) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [count]);

  const preview = previewModel(model, draft);
  return (
    <section className="screen-editor" data-screen-editor="editor" data-object={model.object} data-screen={model.screen}>
      <header className="screen-editor-head">
        <div>
          <h2>{t('screenEditor.title')} · {model.ui.object.label}</h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: model.publishedVersionId })}</p>
        </div>
        <nav className="screen-editor-buttons" aria-label={t('screenEditor.screens')}>
          {model.screens.map(s => <button key={s} type="button" aria-pressed={s === model.screen} onClick={() => (s === model.screen ? undefined : count ? setLeaving(s) : open(s))}>{t(`screenEditor.screen_${s}`, { defaultValue: s })}</button>)}
        </nav>
        <div className="screen-editor-buttons">
          <span role="status" data-change-count={count}>{count ? t('screenEditor.changes', { count }) : t('screenEditor.noChanges')}</span>
          <button type="button" disabled={!history.past.length} onClick={() => setHistory(undo)}>{t('screenEditor.undo')}</button>
          <button type="button" disabled={!history.future.length} onClick={() => setHistory(redo)}>{t('screenEditor.redo')}</button>
        </div>
      </header>
      {leaving && <div role="alert" className="screen-editor-issues">
        <p>{t('screenEditor.leave')}</p>
        <button type="button" onClick={() => { const s = leaving; setLeaving(undefined); open(s); }}>{t('screenEditor.leaveYes')}</button>
        <button type="button" onClick={() => setLeaving(undefined)}>{t('screenEditor.leaveNo')}</button>
      </div>}
      <p className="screen-editor-hint">{t('screenEditor.hiddenHint')}</p>
      <div className="screen-editor-layout">
        <div>
          <ScreenBoard model={model} draft={draft} changed={changed} problemsAt={problemsAt} activeTab={tab} setActiveTab={setActiveTab} edit={edit} disabled={false} />
          <div className="screen-editor-adds">
            <TitleForm kind="section" disabled={!tab} onAdd={titles => edit(addSection(draft, tab, titles))} />
            <TitleForm kind="tab" disabled={false} onAdd={titles => edit(addTab(draft, titles))} />
          </div>
          <StagePanel canPublish={model.canPublish} changeCount={count} onProblems={setProblems} onPublished={reload}
            actions={{ ...actions, stage: note => actions.stage(draft, note) }} />
        </div>
        <aside className="screen-editor-preview" aria-label={t('screenEditor.preview')}>
          <h3>{t('screenEditor.preview')}</h3>
          {/* F10-9: inside .engine-ui, so the narrow-screen parts stay hidden on a wide preview as on the work screen. */}
          <div className="engine-ui"><DetailView key={tab} model={preview} record={previewRecord(model)} navigate={() => undefined} editable={false} initialTab={tab} /></div>
        </aside>
      </div>
    </section>
  );
}
