// F17-5: the accounts not visited for the company's idle days (or the days asked), never-visited first; mine only from the
// home screen. Texts are `activity.text.visits.*`.
import { useState } from 'react';
import type { EngineUiModel } from './types';
import type { IdleAccountsView, InsightClient, InsightPlace } from './insight-types';
import { fill, numberText, textFor } from './insight-types';
import { errorText } from './text';
import { useLoad } from './use-load';

const PAGE = 200;

export interface IdleListProps { model: EngineUiModel; locale: string; view: IdleAccountsView; mine: boolean; grades: Map<string, string>; onDays(days: number): void; go(place: InsightPlace): void }

export function IdleList({ model, locale, view, mine, grades, onDays, go }: IdleListProps) {
  const t = textFor(model, 'activity.text.visits'), [days, setDays] = useState(String(view.days));
  return (
    <div className="engine-visits" data-engine="idle">
      <header className="engine-home-head">
        <h1>{t(mine ? 'idleMine' : 'idleTitle')}</h1>
        <button type="button" className="engine-link" data-visits-go="visits" onClick={() => go({ kind: 'visits' })}>{t('title')}</button>
      </header>
      <form className="engine-visits-filter" onSubmit={e => { e.preventDefault(); const n = Number(days); if (Number.isInteger(n) && n > 0) onDays(n); }}>
        <label>{t('idleDays')} <input type="number" min={1} max={3650} name="days" value={days} onChange={e => setDays(e.target.value)} /></label>
        <button type="submit" className="engine-button">{t('apply')}</button>
      </form>
      <p className="engine-home-sub" data-idle-total>{fill(t('idleTotal'), { n: numberText(locale, view.total), days: view.days })}{view.total > view.items.length ? ` · ${fill(t('idleShown'), { n: view.items.length })}` : ''}</p>
      {view.items.length === 0 ? <p className="engine-empty">{t('idleEmpty')}</p> : (
        <div className="engine-table-wrap"><table className="engine-table">
          <thead><tr><th>{t('account')}</th><th>{t('owner')}</th><th>{t('grade')}</th><th>{t('lastVisit')}</th><th>{t('daysSince')}</th></tr></thead>
          <tbody>{view.items.map(r => (
            <tr key={r.id} data-idle={r.id}>
              <td><button type="button" className="engine-link" onClick={() => go({ kind: 'record', object: 'account', id: r.id })}>{r.name ?? r.id}</button></td>
              <td>{r.ownerName ?? t('noOwner')}</td><td>{r.grade ? grades.get(r.grade) ?? r.grade : '-'}</td>
              <td>{r.lastVisit ?? t('never')}</td><td>{r.daysSince === null ? '-' : numberText(locale, r.daysSince)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

export function IdleAccounts({ client, locale, mine, go }: { client: InsightClient; locale: string; mine: boolean; go(place: InsightPlace): void }) {
  const [days, setDays] = useState<number>();
  const model = useLoad(`visits-model/${locale}`, () => client.model('activity', locale));
  const account = useLoad(`visits-account/${locale}`, () => client.model('account', locale));
  const view = useLoad(`idle/${mine}/${days ?? ''}`, () => client.idleAccounts({ limit: String(PAGE), ...(mine ? { mine: 'true' } : {}), ...(days ? { days: String(days) } : {}) }));
  if (model.state === 'failed') return <p className="engine-errors" role="alert">{model.failure.code}</p>;
  if (model.state !== 'ready') return <p role="status">…</p>;
  if (view.state === 'failed') return <p className="engine-errors" role="alert">{errorText(model.data, view.failure.code)}</p>;
  if (view.state !== 'ready') return <p role="status">{model.data.texts['engine.loading'] ?? '…'}</p>;
  const grades = new Map((account.state === 'ready' ? account.data.fields.find(f => f.key === 'acc_rating')?.options ?? [] : []).map(o => [o.code, o.label] as const));
  return <IdleList key={view.data.days} model={model.data} locale={locale} view={view.data} mine={mine} grades={grades} onDays={setDays} go={go} />;
}
