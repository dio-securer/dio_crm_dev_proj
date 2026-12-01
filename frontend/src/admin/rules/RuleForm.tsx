// One rule in the rule editor (F7-4): when it applies, its condition rows ("all" or "any"), its effects and its message in
// both languages. Only tightening effects can be chosen; the server refuses anything else again. Texts come from i18n (G04).
import { useTranslation } from 'react-i18next';
import { FIELD_EFFECTS, LOCALES, opsFor } from './rule-model';
import type { EditorField, Op, Row, RuleDraft, Trigger } from './rule-model';

export interface RuleFormProps {
  rule: RuleDraft; fields: readonly EditorField[]; actions: readonly { key: string; label: string }[];
  onChange: (next: RuleDraft) => void; onRename: (id: string) => void;
}

const TRIGGERS: readonly Trigger[] = ['DISPLAY', 'SAVE', 'ACTION'];

function ValueInput({ field, row, onChange }: { field?: EditorField; row: Row; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  if (row.op === 'isEmpty' || row.op === 'notEmpty') return null;
  if (field?.options && row.op !== 'in') return (
    <select aria-label={t('ruleEditor.value')} value={row.value} onChange={e => onChange(e.target.value)}>
      <option value="" />{field.options.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
    </select>);
  if (field?.type === 'boolean') return (
    <select aria-label={t('ruleEditor.value')} value={row.value} onChange={e => onChange(e.target.value)}>
      <option value="" /><option value="true">{t('ruleEditor.yes')}</option><option value="false">{t('ruleEditor.no')}</option>
    </select>);
  return <input aria-label={t('ruleEditor.value')} value={row.value} maxLength={200} placeholder={row.op === 'in' ? t('ruleEditor.listHint') : undefined}
    type={field?.type === 'date' ? 'date' : 'text'} onChange={e => onChange(e.target.value)} />;
}

export function RuleForm({ rule, fields, actions, onChange, onRename }: RuleFormProps) {
  const { t } = useTranslation();
  const set = (patch: Partial<RuleDraft>) => onChange({ ...rule, ...patch });
  const setRow = (i: number, patch: Partial<Row>) => set({ rows: rule.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const writable = fields.filter(f => !f.system);
  const onTrigger = (trigger: Trigger) => set({ trigger, effects: rule.effects.map(e => ((e.effect === 'actionOff') === (trigger === 'ACTION') ? e : { target: '', effect: trigger === 'ACTION' ? 'actionOff' : 'readOnly' })) });
  return (
    <div className="rule-form" data-rule-form={rule.id}>
      <label>{t('ruleEditor.id')} <input value={rule.id} maxLength={41} onChange={e => onRename(e.target.value)} /></label>
      <fieldset>
        <legend>{t('ruleEditor.when')}</legend>
        {TRIGGERS.map(x => <label key={x}><input type="radio" name={`trigger-${rule.id}`} checked={rule.trigger === x} onChange={() => onTrigger(x)} /> {t(`ruleEditor.trigger_${x}`)}</label>)}
      </fieldset>
      <fieldset data-rule-condition>
        <legend>{t('ruleEditor.condition')}</legend>
        {rule.fixed !== undefined ? <><p className="screen-editor-hint">{t('ruleEditor.fixedHint')}</p><pre>{JSON.stringify(rule.fixed, null, 1)}</pre></> : <>
          {rule.rows.length > 1 && <select aria-label={t('ruleEditor.mode')} value={rule.mode} onChange={e => set({ mode: e.target.value as 'all' | 'any' })}>
            <option value="all">{t('ruleEditor.mode_all')}</option><option value="any">{t('ruleEditor.mode_any')}</option></select>}
          {rule.rows.map((row, i) => {
            const field = fields.find(f => f.key === row.field);
            return (
              <div key={i} className="rule-row" data-rule-row={i}>
                <select aria-label={t('ruleEditor.field')} value={row.field} onChange={e => setRow(i, { field: e.target.value, value: '' })}>
                  <option value="" />{fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
                <select aria-label={t('ruleEditor.op')} value={row.op} onChange={e => setRow(i, { op: e.target.value as Op })}>
                  {opsFor(field).map(op => <option key={op} value={op}>{t(`ruleEditor.op_${op}`)}</option>)}
                </select>
                <ValueInput field={field} row={row} onChange={value => setRow(i, { value })} />
                <button type="button" disabled={rule.rows.length === 1} onClick={() => set({ rows: rule.rows.filter((_, j) => j !== i) })}>{t('ruleEditor.removeRow')}</button>
              </div>);
          })}
          <button type="button" onClick={() => set({ rows: [...rule.rows, { field: '', op: 'eq', value: '' }] })}>{t('ruleEditor.addRow')}</button>
        </>}
      </fieldset>
      <fieldset data-rule-effects>
        <legend>{t('ruleEditor.effects')}</legend>
        {rule.effects.map((e, i) => (
          <div key={i} className="rule-row" data-rule-effect={i}>
            <select aria-label={t('ruleEditor.target')} value={e.target} onChange={ev => set({ effects: rule.effects.map((x, j) => (j === i ? { ...x, target: ev.target.value } : x)) })}>
              <option value="" />
              {rule.trigger === 'ACTION' ? actions.map(a => <option key={a.key} value={a.key}>{a.label}</option>) : writable.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
            {rule.trigger === 'ACTION' ? <span>{t('ruleEditor.effect_actionOff')}</span> :
              <select aria-label={t('ruleEditor.effect')} value={e.effect} onChange={ev => set({ effects: rule.effects.map((x, j) => (j === i ? { ...x, effect: ev.target.value as typeof e.effect } : x)) })}>
                {FIELD_EFFECTS.map(k => <option key={k} value={k}>{t(`ruleEditor.effect_${k}`)}</option>)}
              </select>}
            <button type="button" disabled={rule.effects.length === 1} onClick={() => set({ effects: rule.effects.filter((_, j) => j !== i) })}>{t('ruleEditor.removeRow')}</button>
          </div>))}
        <button type="button" onClick={() => set({ effects: [...rule.effects, { target: '', effect: rule.trigger === 'ACTION' ? 'actionOff' : 'readOnly' }] })}>{t('ruleEditor.addEffect')}</button>
      </fieldset>
      <fieldset>
        <legend>{t('ruleEditor.message')}</legend>
        {LOCALES.map(l => <label key={l}>{t(`screenEditor.title_${l}`)} <input maxLength={300} value={rule.messages[l]} onChange={e => set({ messages: { ...rule.messages, [l]: e.target.value } })} /></label>)}
      </fieldset>
    </div>
  );
}
