// The workflow table editor (F4-5, docs/framework/design/F4-flow.md): states from the state field's code group, the start
// state, and a transition table "from / to / action / condition". Actions are only chosen, never made here. Saving stages a
// version with only this workflow.json changed; the server runs the load checks first. Publish and roll back are shown to
// those who may (canPublish), and the server checks again.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConditionEditor } from '../AdvancedDesigner';
import { WorkflowDiagram } from './WorkflowDiagram';
import { StateDetailsEditor } from './StateDetailsEditor';
import { EditorModel, Workflow, addTransition, removeTransition, setTransition, startingWorkflow, toggleState } from './workflow-model';
import './workflow.css';

export type StageResult = { ok: true; id: number } | { ok: false; code: string; issues: { code: string; path: string; message: string }[] };
export interface WorkflowEditorProps {
  model: EditorModel;
  stage: (workflow: Workflow, note: string) => Promise<StageResult>;
  publish: (id: number) => Promise<{ id: number }>;
  rollback: () => Promise<{ id: number }>;
}

export function WorkflowEditor({ model, stage, publish, rollback }: WorkflowEditorProps) {
  const { t } = useTranslation();
  const [w, setW] = useState<Workflow>(() => startingWorkflow(model));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [staged, setStaged] = useState<number | undefined>();
  const [message, setMessage] = useState<{ ok: boolean; text: string; issues?: { code: string; path: string; message: string }[] } | undefined>();
  const codes = model.states.map(s => s.code);
  const stateLabel = (c: string) => model.states.find(s => s.code === c)?.label ?? c;
  const actionLabel = (k: string) => model.actions.find(a => a.key === k)?.label ?? k;
  const fields = model.fields.map(f => f.key);
  const edit = (next: Workflow) => { setW(next); setStaged(undefined); };
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); } catch (e) { setMessage({ ok: false, text: t('workflowEditor.error', { code: (e as Error).message }) }); } finally { setBusy(false); } };
  const doStage = () => run(async () => {
    const r = await stage(w, note);
    if (r.ok) { setStaged(r.id); setMessage({ ok: true, text: t('workflowEditor.staged', { id: r.id }) }); }
    else setMessage({ ok: false, text: r.code === 'INVALID_METADATA' ? t('workflowEditor.invalid') : r.code === 'STALE_BASE' ? t('workflowEditor.stale') : t('workflowEditor.error', { code: r.code }), issues: r.issues });
  });
  if (!codes.length) return <p role="alert">{t('workflowEditor.noStates')}</p>;
  return (
    <section className="workflow-editor" data-workflow="editor">
      <h2>{t('workflowEditor.title')} · {model.object}</h2>
      <label><input type="checkbox" checked={w.enabled} onChange={e => edit({ ...w, enabled: e.target.checked })} /> {t('workflowEditor.enabled')}</label>
      <fieldset><legend>{t('workflowEditor.states')}</legend>
        <div className="workflow-states">{codes.map(c => <label key={c}><input type="checkbox" data-state={c} checked={w.states.includes(c)} onChange={() => edit(toggleState(w, codes, c))} /> {stateLabel(c)}</label>)}</div>
      </fieldset>
      <label>{t('workflowEditor.start')} <select aria-label={t('workflowEditor.start')} value={w.startState} onChange={e => edit({ ...w, startState: e.target.value })}>{w.states.map(c => <option key={c} value={c}>{stateLabel(c)}</option>)}</select></label>
      <table>
        <caption>{t('workflowEditor.transitions')}</caption>
        <thead><tr><th>{t('workflowEditor.from')}</th><th>{t('workflowEditor.to')}</th><th>{t('workflowEditor.action')}</th><th>{t('workflowEditor.guard')}</th><th /></tr></thead>
        <tbody>{w.transitions.map((tr, i) => (
          <tr key={i} data-transition={i}>
            <td><select aria-label={`${t('workflowEditor.from')} ${i + 1}`} value={tr.from} onChange={e => edit(setTransition(w, i, { from: e.target.value }))}>{w.states.map(c => <option key={c} value={c}>{stateLabel(c)}</option>)}</select></td>
            <td><select aria-label={`${t('workflowEditor.to')} ${i + 1}`} value={tr.to} onChange={e => edit(setTransition(w, i, { to: e.target.value }))}>{w.states.map(c => <option key={c} value={c}>{stateLabel(c)}</option>)}</select></td>
            <td><select aria-label={`${t('workflowEditor.action')} ${i + 1}`} value={tr.actionKey} onChange={e => edit(setTransition(w, i, { actionKey: e.target.value }))}>{model.actions.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}</select></td>
            <td><ConditionEditor value={tr.guard} fields={fields} onChange={guard => edit(setTransition(w, i, { guard }))} /></td>
            <td><button type="button" onClick={() => edit(removeTransition(w, i))}>{t('workflowEditor.remove')}</button></td>
          </tr>))}
        </tbody>
      </table>
      {model.actions.length ? <button type="button" onClick={() => edit(addTransition(w, model.actions[0].key))}>{t('workflowEditor.add')}</button> : <p>{t('workflowEditor.noActions')}</p>}
      <StateDetailsEditor workflow={w} fields={model.fields} stateLabel={stateLabel} onChange={edit} />
      <WorkflowDiagram workflow={w} stateLabel={stateLabel} actionLabel={actionLabel} title={t('workflowEditor.diagram')} />
      <label>{t('workflowEditor.note')} <input aria-label={t('workflowEditor.note')} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div>
        <button type="button" data-workflow-stage disabled={busy} onClick={() => void doStage()}>{t('workflowEditor.stage')}</button>
        {model.canPublish && staged !== undefined && <button type="button" data-workflow-publish disabled={busy} onClick={() => void run(async () => { const r = await publish(staged); setStaged(undefined); setMessage({ ok: true, text: t('workflowEditor.published', { id: r.id }) }); })}>{t('workflowEditor.publish')}</button>}
        {model.canPublish && <button type="button" data-workflow-rollback disabled={busy} onClick={() => void run(async () => { const r = await rollback(); setMessage({ ok: true, text: t('workflowEditor.rolledBack', { id: r.id }) }); })}>{t('workflowEditor.rollback')}</button>}
      </div>
      {message && <div role={message.ok ? 'status' : 'alert'} className={message.ok ? 'workflow-ok' : 'workflow-issues'}>
        <p>{message.text}</p>
        {message.issues && <ul>{message.issues.map((x, i) => <li key={i} data-issue={x.code}>{x.code} · {x.path} · {x.message}</li>)}</ul>}
      </div>}
    </section>
  );
}
