// One published field in the field editor (F8-3): its names in both languages, and what may change without breaking stored
// values: required to optional, a longer text, choices (not the workflow's states), hide or show. A field that is used
// elsewhere (access, workflow, actions, rules, ...) cannot be hidden; the places are listed.
import { useTranslation } from 'react-i18next';
import { FORMATS, LOCALES, RANGE_TYPES, hideBlock, newOption } from './field-model';
import type { FieldDraft, ModelField } from './field-model';
import { OptionsTable } from './OptionsTable';

export interface FieldPaneProps { field: ModelField; draft: FieldDraft; onChange: (next: FieldDraft) => void; onReset: () => void }

export function FieldPane({ field, draft, onChange, onReset }: FieldPaneProps) {
  const { t } = useTranslation();
  const set = (patch: Partial<FieldDraft>) => onChange({ ...draft, ...patch });
  const block = hideBlock(field);
  return (
    <div className="rule-form" data-field-pane={field.key}>
      <h3>{field.label} <code>{field.key}</code> · {t(`fieldEditor.type_${field.type}`, { defaultValue: field.type })}</h3>
      {field.system && <p className="screen-editor-hint">{t('fieldEditor.systemHint')}</p>}
      <fieldset>
        <legend>{t('fieldEditor.labels')}</legend>
        {LOCALES.map(l => <label key={l}>{t(`fieldEditor.label_${l}`)} <input maxLength={100} value={draft.labels[l]}
          onChange={e => set({ labels: { ...draft.labels, [l]: e.target.value } })} /></label>)}
      </fieldset>
      {!field.system && !draft.hidden && <>
        {field.required && <label><input type="checkbox" checked={draft.required} disabled={!field.required} data-field-required
          onChange={e => set({ required: e.target.checked })} /> {t('fieldEditor.required')}</label>}
        {!field.required && <p className="screen-editor-hint">{t('fieldEditor.optionalHint')}</p>}
        <label>{t('fieldEditor.companies')} <input value={draft.companies} maxLength={300} data-field-companies placeholder={t('fieldEditor.companiesAll')}
          onChange={e => set({ companies: e.target.value })} /></label>
        <p className="screen-editor-hint">{t('fieldEditor.companiesHint')}</p>
        {field.type === 'text' && <label>{t('fieldEditor.maxLength')} <input inputMode="numeric" value={draft.maxLength} placeholder="4000" data-field-length
          onChange={e => set({ maxLength: e.target.value })} /> <span className="screen-editor-hint">{t('fieldEditor.lengthHint')}</span></label>}
        {field.type === 'text' && <label>{t('fieldEditor.format')} <select value={draft.format} data-field-format onChange={e => set({ format: e.target.value })}>
          <option value="">{t('fieldEditor.format_none')}</option>
          {FORMATS.map(f => <option key={f} value={f}>{t(`fieldEditor.format_${f}`)}</option>)}
        </select></label>}
        {RANGE_TYPES.includes(field.type) && <span data-field-range>
          <label>{t('fieldEditor.min')} <input inputMode="decimal" value={draft.min} onChange={e => set({ min: e.target.value })} /></label>
          <label>{t('fieldEditor.max')} <input inputMode="decimal" value={draft.max} onChange={e => set({ max: e.target.value })} /></label>
        </span>}
        {(field.type === 'text' || RANGE_TYPES.includes(field.type)) && <p className="screen-editor-hint">{t('fieldEditor.checkHint')}</p>}
        {field.type === 'text' && (draft.toEnum
          ? <fieldset data-field-to-enum>
            <legend>{t('fieldEditor.toEnum')}</legend>
            <p className="screen-editor-hint">{t('fieldEditor.toEnumHint')}</p>
            <OptionsTable options={draft.toEnum} published={[]} onChange={toEnum => set({ toEnum })} />
            <button type="button" onClick={() => set({ toEnum: undefined })}>{t('fieldEditor.toEnumCancel')}</button>
          </fieldset>
          : <button type="button" data-field-to-enum-start onClick={() => set({ toEnum: [newOption()] })}>{t('fieldEditor.toEnum')}</button>)}
        {draft.options && (field.workflowState
          ? <p className="screen-editor-hint">{t('fieldEditor.workflowHint')}</p>
          : <OptionsTable options={draft.options} published={(field.options ?? []).map(o => o.code)} onChange={options => set({ options })} />)}
      </>}
      <div className="screen-editor-buttons">
        {draft.hidden
          ? <button type="button" data-field-show onClick={() => set({ hidden: false })}>{t('fieldEditor.show')}</button>
          : <button type="button" data-field-hide disabled={block !== undefined} onClick={() => set({ hidden: true })}>{t('fieldEditor.hide')}</button>}
        <button type="button" onClick={onReset}>{t('fieldEditor.reset')}</button>
      </div>
      {draft.hidden && <p className="screen-editor-hint">{t('fieldEditor.hiddenHint')}</p>}
      {!draft.hidden && block && <div className="screen-editor-hint" data-field-hide-block={block}>
        <p>{t(`fieldEditor.hideBlock_${block}`)}</p>
        {field.uses.length > 0 && <ul>{field.uses.map(u => <li key={u}><code>{u}</code></li>)}</ul>}
      </div>}
    </div>
  );
}
