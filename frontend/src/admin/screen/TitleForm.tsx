// A new section or tab (F6-3): its title in both languages. The id and title key are made by the edit (screen-model.ts).
import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCALES, titlesOk } from './screen-model';
import type { Locale } from './screen-model';

export function TitleForm({ kind, disabled, onAdd }: { kind: 'section' | 'tab'; disabled: boolean; onAdd: (titles: Record<Locale, string>) => void }) {
  const { t } = useTranslation();
  const empty = { 'ko-KR': '', 'en-US': '' };
  const [titles, setTitles] = useState<Record<Locale, string>>(empty);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!titlesOk(titles)) return; onAdd(titles); setTitles(empty); };
  return (
    <form className="screen-editor-add" data-add={kind} onSubmit={submit}>
      <strong>{t(kind === 'section' ? 'screenEditor.addSection' : 'screenEditor.addTab')}</strong>
      {LOCALES.map(l => <label key={l}>{t(`screenEditor.title_${l}`)} <input maxLength={200} disabled={disabled} value={titles[l]} onChange={e => setTitles({ ...titles, [l]: e.target.value })} /></label>)}
      <button type="submit" disabled={disabled || !titlesOk(titles)}>{t('screenEditor.add')}</button>
    </form>
  );
}
