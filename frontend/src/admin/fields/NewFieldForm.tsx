// A new field in the field editor (F8-3): key, type, names in both languages, required, length or choices, and the screens
// and sections to put it on (at the end of the section). The key cannot change after it is published.
import { useTranslation } from 'react-i18next';
import { EDITABLE_TYPES, LOCALES } from './field-model';
import type { FieldEditorModel, NewFieldDraft } from './field-model';
import { OptionsTable } from './OptionsTable';

export interface NewFieldFormProps { draft: NewFieldDraft; screens: FieldEditorModel['screens']; onChange: (next: NewFieldDraft) => void; onRemove: () => void }

export function NewFieldForm({ draft, screens, onChange, onRemove }: NewFieldFormProps) {
  const { t } = useTranslation();
  const set = (patch: Partial<NewFieldDraft>) => onChange({ ...draft, ...patch });
  const placed = (screen: string) => draft.place.find(p => p.screen === screen)?.section ?? '';
  const place = (screen: string, section: string) => set({ place: [...draft.place.filter(p => p.screen !== screen), ...(section ? [{ screen, section }] : [])] });
  return (
    <div className="rule-form" data-field-new={draft.key || 'new'}>
      <h3>{t('fieldEditor.newField')}</h3>
      <label>{t('fieldEditor.key')} <input value={draft.key} maxLength={60} data-field-key onChange={e => set({ key: e.target.value.toLowerCase() })} /></label>
      <p className="screen-editor-hint">{t('fieldEditor.keyHint')}</p>
      <label>{t('fieldEditor.type')} <select value={draft.type} data-field-type onChange={e => set({ type: e.target.value, maxLength: '', options: [] })}>
        {EDITABLE_TYPES.map(k => <option key={k} value={k}>{t(`fieldEditor.type_${k}`)}</option>)}
      </select></label>
      <fieldset>
        <legend>{t('fieldEditor.labels')}</legend>
        {LOCALES.map(l => <label key={l}>{t(`fieldEditor.label_${l}`)} <input maxLength={100} value={draft.labels[l]}
          onChange={e => set({ labels: { ...draft.labels, [l]: e.target.value } })} /></label>)}
      </fieldset>
      <label>{t('fieldEditor.companies')} <input value={draft.companies} maxLength={300} data-field-companies placeholder={t('fieldEditor.companiesAll')}
        onChange={e => set({ companies: e.target.value })} /></label>
      <p className="screen-editor-hint">{t('fieldEditor.companiesNewHint')}</p>
      <label><input type="checkbox" checked={draft.required} onChange={e => set({ required: e.target.checked })} /> {t('fieldEditor.required')}</label>
      {draft.required && <p className="screen-editor-hint">{t('fieldEditor.requiredNewHint')}</p>}
      {draft.type === 'text' && <label>{t('fieldEditor.maxLength')} <input inputMode="numeric" value={draft.maxLength} placeholder="4000"
        onChange={e => set({ maxLength: e.target.value })} /></label>}
      {draft.type === 'enum' && <OptionsTable options={draft.options} published={[]} onChange={options => set({ options })} />}
      <fieldset data-field-place>
        <legend>{t('fieldEditor.place')}</legend>
        {screens.map(s => <label key={s.key}>{s.key} <select value={placed(s.key)} onChange={e => place(s.key, e.target.value)}>
          <option value="">{t('fieldEditor.notPlaced')}</option>
          {s.sections.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select></label>)}
      </fieldset>
      <button type="button" onClick={onRemove}>{t('fieldEditor.removeNew')}</button>
    </div>
  );
}
