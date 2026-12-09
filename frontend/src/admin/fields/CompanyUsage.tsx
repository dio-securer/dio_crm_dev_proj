// The usage of the object's fields by company (F13-3): one row per field, one column per company code the settings name.
// A field without a company list is used by every company. Fields used by no company in the list, or by one only, are
// easy to spot. Built from the drafts, so a change shows before it is staged.
import { useTranslation } from 'react-i18next';
import { companiesIn } from './field-model';
import type { FieldDraft, FieldEditorModel } from './field-model';

export interface CompanyUsageProps { model: FieldEditorModel; drafts: Record<string, FieldDraft> }

export function CompanyUsage({ model, drafts }: CompanyUsageProps) {
  const { t } = useTranslation();
  const listed = new Set(model.companyCodes ?? []);
  for (const d of Object.values(drafts)) companiesIn(d.companies).forEach(c => listed.add(c));
  const columns = [...listed].sort();
  return (
    <table className="field-editor-table" data-field-usage>
      <thead><tr><th>{t('fieldEditor.name')}</th><th>{t('fieldEditor.usageAll')}</th>{columns.map(c => <th key={c}><code>{c}</code></th>)}</tr></thead>
      <tbody>{model.fields.filter(f => !f.system).map(f => {
        const codes = companiesIn(drafts[f.key]?.companies ?? '');
        const all = codes.length === 0;
        return (
          <tr key={f.key} data-field-usage-row={f.key} data-field-usage-count={all ? 'all' : codes.length}>
            <td>{f.label} <code>{f.key}</code></td>
            <td>{all ? t('fieldEditor.usageYes') : ''}</td>
            {columns.map(c => <td key={c}>{all || codes.includes(c) ? t('fieldEditor.usageYes') : ''}</td>)}
          </tr>);
      })}</tbody>
    </table>
  );
}
