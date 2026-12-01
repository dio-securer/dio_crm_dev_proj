// The rule editor (F7-4, docs/framework/design/F7-rules.md §5): the object's rules as a list, one rule's form, a "try it"
// panel that runs the drafts on typed values with the screen's own rule calculation (no data is read), and the stage panel
// shared with the screen editor. Rules only tighten; the server checks every rule again (E01-E04) before it stages.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ruleEffects } from '@dio-crm/engine-ui';
import type { UiRule } from '@dio-crm/engine-ui';
import { StagePanel } from '../screen/StagePanel';
import type { StageActions } from '../screen/StagePanel';
import { RuleForm } from './RuleForm';
import { draftOf, draftProblems, newRule, renamed, screenRulesOf, stageBody, valueOf } from './rule-model';
import type { Locale, RuleDraft } from './rule-model';
import type { RuleEditorModel } from './rule-api';
import '../screen/screen-editor.css';

export interface RuleEditorProps {
  model: RuleEditorModel; locale: Locale;
  actions: Omit<StageActions, 'stage'> & { stage: (body: ReturnType<typeof stageBody>, note: string) => ReturnType<StageActions['stage']> };
  reload: () => void;
}

function TryPanel({ model, drafts, locale }: { model: RuleEditorModel; drafts: readonly RuleDraft[]; locale: Locale }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const used = [...new Set(drafts.flatMap(d => d.rows.map(r => r.field)).filter(Boolean))];
  const values = Object.fromEntries(used.map(k => [k, typed[k] === undefined || typed[k] === '' ? null : valueOf(model.fields.find(f => f.key === k), { field: k, op: 'eq', value: typed[k] })]));
  const rules = screenRulesOf(drafts, model.fields, locale) as UiRule[];
  const fx = ruleEffects(rules, ['DISPLAY', 'SAVE', 'ACTION'], values);
  const labelOf = (key: string) => model.fields.find(f => f.key === key)?.label ?? model.actions.find(a => a.key === key)?.label ?? key;
  const lines = (['hidden', 'required', 'readOnly', 'actionOff'] as const).flatMap(k => Object.entries(fx[k]).map(([target, ids]) => `${t(`ruleEditor.effect_${k}`)}: ${labelOf(target)} (${ids.join(', ')})`));
  return (
    <aside className="screen-editor-preview" aria-label={t('ruleEditor.try')} data-rule-try>
      <h3>{t('ruleEditor.try')}</h3>
      <p className="screen-editor-hint">{t('ruleEditor.tryHint')}</p>
      {used.map(k => {
        const options = model.fields.find(f => f.key === k)?.options;
        return <label key={k} className="rule-row">{labelOf(k)} {options
          ? <select value={typed[k] ?? ''} onChange={e => setTyped({ ...typed, [k]: e.target.value })}><option value="" />{options.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}</select>
          : <input value={typed[k] ?? ''} onChange={e => setTyped({ ...typed, [k]: e.target.value })} />}</label>;
      })}
      <ul data-rule-try-result>{lines.length ? lines.map(l => <li key={l}>{l}</li>) : <li>{t('ruleEditor.tryNone')}</li>}</ul>
    </aside>
  );
}

export function RuleEditor({ model, locale, actions, reload }: RuleEditorProps) {
  const { t } = useTranslation();
  const start = useMemo(() => model.rules.map(r => draftOf(r, model.messages)), [model]);
  const [drafts, setDrafts] = useState<RuleDraft[]>(start);
  const [current, setCurrent] = useState(0);
  const changed = JSON.stringify(drafts) !== JSON.stringify(start);
  const problems = draftProblems(drafts);
  const rule = drafts[current];
  const replace = (next: RuleDraft) => setDrafts(ds => ds.map((d, i) => (i === current ? next : d)));

  useEffect(() => {
    if (!changed) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  return (
    <section className="screen-editor" data-rule-editor={model.object}>
      <header className="screen-editor-head">
        <div>
          <h2>{t('ruleEditor.title')} · {model.label}</h2>
          <p className="screen-editor-hint">{t('screenEditor.version', { id: model.publishedVersionId })}</p>
        </div>
        <span role="status" data-rule-changed={changed}>{changed ? t('ruleEditor.changed') : t('screenEditor.noChanges')}</span>
      </header>
      <p className="screen-editor-hint">{t('ruleEditor.hint')}</p>
      <div className="screen-editor-layout">
        <div>
          <nav className="screen-editor-buttons" aria-label={t('ruleEditor.list')}>
            {drafts.map((d, i) => <button key={i} type="button" aria-pressed={i === current} data-rule={d.id} onClick={() => setCurrent(i)}>{d.id}</button>)}
            <button type="button" data-rule-add onClick={() => { setDrafts(ds => [...ds, newRule(model.object, ds.map(d => d.id))]); setCurrent(drafts.length); }}>{t('ruleEditor.add')}</button>
          </nav>
          {drafts.length === 0 && <p>{t('ruleEditor.empty')}</p>}
          {rule && <>
            <RuleForm rule={rule} fields={model.fields} actions={model.actions} onChange={replace} onRename={id => replace(renamed(model.object, rule, id))} />
            <button type="button" data-rule-remove onClick={() => { setDrafts(ds => ds.filter((_, i) => i !== current)); setCurrent(0); }}>{t('ruleEditor.remove')}</button>
          </>}
          {problems.length > 0 && <ul className="screen-editor-issues" data-rule-problems>{problems.map((p, i) => <li key={i}>{p.id}: {t(`ruleEditor.problem_${p.problem}`)}</li>)}</ul>}
          <StagePanel canPublish={model.canPublish} changeCount={changed && !problems.length ? 1 : 0} onProblems={() => undefined} onPublished={reload}
            actions={{ ...actions, stage: note => actions.stage(stageBody(model.object, drafts, model.fields), note) }} />
        </div>
        <TryPanel model={model} drafts={drafts} locale={locale} />
      </div>
    </section>
  );
}
