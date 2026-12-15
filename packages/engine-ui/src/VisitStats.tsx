// F17-5: the visit statistics: per owner, visits, visited accounts, average stay and last visit, for a period, a unit and
// an account grade. Texts are `activity.text.visits.*`; the grade choices are the account field `acc_rating`.
import { useState } from 'react';
import type { EngineUiModel, UiOption } from './types';
import type { InsightClient, InsightPlace, InsightQuery, VisitStatsView } from './insight-types';
import { fill, numberText, textFor } from './insight-types';
import { errorText } from './text';
import { useLoad } from './use-load';

export interface VisitFilter { from: string; to: string; unit: string; grade: string }
export interface VisitStatsTableProps {
  model: EngineUiModel; locale: string; view: VisitStatsView; grades: UiOption[]; filter: VisitFilter;
  onFilter(next: VisitFilter): void; go(place: InsightPlace): void;
}

export function VisitStatsTable({ model, locale, view, grades, filter, onFilter, go }: VisitStatsTableProps) {
  const t = textFor(model, 'activity.text.visits');
  const [draft, setDraft] = useState(filter);
  const stay = (v: number | null) => (v === null ? '-' : fill(t('minutes'), { n: numberText(locale, v, 1) }));
  const set = (k: keyof VisitFilter) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  return (
    <div className="engine-visits" data-engine="visits">
      <header className="engine-home-head">
        <h1>{t('title')}</h1>
        <button type="button" className="engine-link" data-visits-go="idle" onClick={() => go({ kind: 'idle' })}>{t('idleTitle')}</button>
      </header>
      <form className="engine-visits-filter" onSubmit={e => { e.preventDefault(); onFilter(draft); }}>
        <label>{t('from')} <input type="date" name="from" value={draft.from} onChange={set('from')} /></label>
        <label>{t('to')} <input type="date" name="to" value={draft.to} onChange={set('to')} /></label>
        <label>{t('unit')} <select name="unit" value={draft.unit} onChange={set('unit')}>
          <option value="">{t('allUnits')}</option>{view.units.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select></label>
        <label>{t('grade')} <select name="grade" value={draft.grade} onChange={set('grade')}>
          <option value="">{t('allGrades')}</option>{grades.map(g => <option key={g.code} value={g.code}>{g.label}</option>)}
        </select></label>
        <button type="submit" className="engine-button">{t('apply')}</button>
      </form>
      <p className="engine-home-sub" data-visits-total>{fill(t('total'), { visits: numberText(locale, view.total.visits), accounts: numberText(locale, view.total.accounts) })} · {t('avgStay')} {stay(view.total.avgStay)}</p>
      {view.rows.length === 0 ? <p className="engine-empty">{t('empty')}</p> : (
        <div className="engine-table-wrap"><table className="engine-table">
          <thead><tr><th>{t('owner')}</th><th>{t('visits')}</th><th>{t('accounts')}</th><th>{t('avgStay')}</th><th>{t('lastVisit')}</th></tr></thead>
          <tbody>{view.rows.map(r => (
            <tr key={r.owner ?? '-'} data-visits-owner={r.owner ?? ''}>
              <td>{r.ownerName ?? t('noOwner')}</td><td>{numberText(locale, r.visits)}</td><td>{numberText(locale, r.accounts)}</td><td>{stay(r.avgStay)}</td><td>{r.lastVisit ?? '-'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

const queryOf = (f: VisitFilter): InsightQuery => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));

export function VisitStats({ client, locale, today, go }: { client: InsightClient; locale: string; today: string; go(place: InsightPlace): void }) {
  const [filter, setFilter] = useState<VisitFilter>({ from: `${today.slice(0, 7)}-01`, to: today, unit: '', grade: '' });
  const model = useLoad(`visits-model/${locale}`, () => client.model('activity', locale));
  const account = useLoad(`visits-account/${locale}`, () => client.model('account', locale));
  const view = useLoad(`visits/${JSON.stringify(filter)}`, () => client.visitStats(queryOf(filter)));
  if (model.state === 'failed') return <p className="engine-errors" role="alert">{model.failure.code}</p>;
  if (model.state !== 'ready') return <p role="status">…</p>;
  if (view.state === 'failed') return <p className="engine-errors" role="alert">{errorText(model.data, view.failure.code)}</p>;
  if (view.state !== 'ready') return <p role="status">{model.data.texts['engine.loading'] ?? '…'}</p>;
  const grades = account.state === 'ready' ? account.data.fields.find(f => f.key === 'acc_rating')?.options ?? [] : [];
  return <VisitStatsTable key={JSON.stringify(filter)} model={model.data} locale={locale} view={view.data} grades={grades} filter={filter} onFilter={setFilter} go={go} />;
}
