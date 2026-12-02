// Choices of a choice field (F8-3): code, name in both languages, in use or not. A published choice keeps its code and
// cannot be removed (stored values use it); it can be renamed, moved or turned off. New choices can be added and removed.
import { useTranslation } from 'react-i18next';
import { LOCALES, newOption } from './field-model';
import type { Option } from './field-model';

export interface OptionsTableProps { options: Option[]; published: readonly string[]; onChange: (next: Option[]) => void }

export function OptionsTable({ options, published, onChange }: OptionsTableProps) {
  const { t } = useTranslation();
  const set = (i: number, patch: Partial<Option>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const move = (i: number, by: number) => { const next = [...options]; const [o] = next.splice(i, 1); next.splice(i + by, 0, o); onChange(next); };
  return (
    <fieldset data-field-options>
      <legend>{t('fieldEditor.options')}</legend>
      {options.map((o, i) => {
        const fixed = published.includes(o.code);
        return (
          <div key={i} className="rule-row" data-field-option={i}>
            <input aria-label={t('fieldEditor.optionCode')} value={o.code} maxLength={50} readOnly={fixed} placeholder="CODE"
              onChange={e => set(i, { code: e.target.value.toUpperCase() })} />
            {LOCALES.map(l => <input key={l} aria-label={t(`fieldEditor.label_${l}`)} value={o.labels[l]} maxLength={100}
              onChange={e => set(i, { labels: { ...o.labels, [l]: e.target.value } })} />)}
            <label><input type="checkbox" checked={o.active} onChange={e => set(i, { active: e.target.checked })} /> {t('fieldEditor.optionActive')}</label>
            <button type="button" disabled={i === 0} aria-label={t('fieldEditor.up')} onClick={() => move(i, -1)}>↑</button>
            <button type="button" disabled={i === options.length - 1} aria-label={t('fieldEditor.down')} onClick={() => move(i, 1)}>↓</button>
            {!fixed && <button type="button" onClick={() => onChange(options.filter((_, j) => j !== i))}>{t('fieldEditor.removeOption')}</button>}
          </div>);
      })}
      <button type="button" data-field-add-option onClick={() => onChange([...options, newOption()])}>{t('fieldEditor.addOption')}</button>
    </fieldset>
  );
}
