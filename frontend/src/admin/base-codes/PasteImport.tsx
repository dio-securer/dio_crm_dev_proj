// F13-307: paste a code list copied from the ERP (a query result with its header line), see what it would add, change and
// turn off per main code, then apply. The server checks the permission and the codes again.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { planCounts } from './base-code-model';
import type { PastedPlan } from './base-code-api';

export interface PasteImportProps { run: (text: string, apply: boolean) => Promise<PastedPlan[]>; onApplied: () => void }

export function PasteImport({ run, onApplied }: PasteImportProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [plans, setPlans] = useState<PastedPlan[] | null>(null);
  const [status, setStatus] = useState('');
  const fail = (e: unknown) => setStatus(t('baseCode.failed', { code: (e as { errorCode?: string }).errorCode ?? (e as Error).message }));
  return (
    <section className="screen-editor-preview" data-base-code-paste>
      <h3>{t('baseCode.pasteTitle')}</h3>
      <p className="screen-editor-hint">{t('baseCode.pasteHint')}</p>
      <textarea rows={6} value={text} aria-label={t('baseCode.pasteTitle')} onChange={e => { setText(e.target.value); setPlans(null); }} />
      <button type="button" disabled={!text.trim()} onClick={() => { void run(text, false).then(setPlans, fail); }}>{t('baseCode.preview')}</button>
      {plans && (
        <>
          <ul>{plans.map(p => <li key={p.mainCd}>{t('baseCode.planCounts', { source: p.mainCd, ...planCounts(p.plan) })}</li>)}</ul>
          <button type="button" onClick={() => { void run(text, true).then(() => { setPlans(null); setText(''); setStatus(t('baseCode.pasteApplied', { count: plans.length })); onApplied(); }, fail); }}>{t('baseCode.apply')}</button>
        </>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
