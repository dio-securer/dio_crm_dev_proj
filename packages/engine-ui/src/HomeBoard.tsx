// F17-5: the home screen (first screen): the company's target and result, mine, the days left, the unit ranking, and how
// many of my accounts have not been visited for the company's idle days. Texts are `sales_target.text.home.*`.
import { useState } from 'react';
import type { EngineUiModel } from './types';
import type { Achieved, IdleAccountsView, InsightClient, InsightPlace, TargetSummaryView } from './insight-types';
import { barWidth, fill, numberText, textFor } from './insight-types';
import { errorText } from './text';
import { useLoad } from './use-load';

export interface HomeViewProps {
  model: EngineUiModel; locale: string; summary: TargetSummaryView; idle?: IdleAccountsView; type: 'MONTH' | 'QUARTER';
  onType(type: 'MONTH' | 'QUARTER'): void; go(place: InsightPlace): void;
}

function Card({ title, a, locale, t, kind }: { title: string; a: Achieved; locale: string; t: (n: string) => string; kind: string }) {
  return (
    <section className="engine-home-card" data-home={kind}>
      <h2>{title}</h2>
      <p className="engine-home-rate">{a.rate === null ? t('noTarget') : `${numberText(locale, a.rate, 1)}%`}</p>
      <div className="engine-home-bar" aria-hidden="true"><span style={{ width: `${barWidth(a.rate)}%` }} /></div>
      <dl className="engine-home-figures">
        <dt>{t('actual')}</dt><dd data-home-actual={kind}>{numberText(locale, a.actual, 2)}</dd>
        <dt>{t('target')}</dt><dd data-home-target={kind}>{numberText(locale, a.target, 2)}</dd>
      </dl>
    </section>
  );
}

export function HomeView({ model, locale, summary, idle, type, onType, go }: HomeViewProps) {
  const t = textFor(model, 'sales_target.text.home'), p = summary.period;
  return (
    <div className="engine-home" data-engine="home">
      <header className="engine-home-head">
        <h1>{t('title')}</h1>
        <div className="engine-home-period" role="group">
          {(['MONTH', 'QUARTER'] as const).map(k => (
            <button key={k} type="button" className={k === type ? 'engine-tab engine-tab-on' : 'engine-tab'} aria-pressed={k === type} data-home-type={k} onClick={() => onType(k)}>{t(k.toLowerCase())}</button>
          ))}
        </div>
        <p className="engine-home-sub">{`${p.from} ~ ${p.to}`} · <span data-home-days-left>{fill(t('daysLeft'), { n: p.daysLeft })}</span> · {t(`basis.${summary.basis}`)}
          {summary.asOf ? ` · ${fill(t('asOf'), { at: summary.asOf.slice(0, 16).replace('T', ' ') })}` : ''}</p>
      </header>
      <div className="engine-home-cards">
        <Card title={t('company')} a={summary.company} locale={locale} t={t} kind="company" />
        <Card title={t('mine')} a={summary.me} locale={locale} t={t} kind="me" />
        {idle && (
          <section className="engine-home-card" data-home="idle">
            <h2>{t('idle')}</h2>
            <p className="engine-home-rate" data-home-idle-count>{numberText(locale, idle.total)}</p>
            <p className="engine-home-sub">{fill(t('idleNote'), { days: idle.days })}</p>
            <button type="button" className="engine-link" data-home-go="idle" onClick={() => go({ kind: 'idle', mine: true })}>{t('idleOpen')}</button>
          </section>
        )}
      </div>
      <section className="engine-section" data-home="units">
        <h2>{t('units')} <span className="engine-count">{summary.units.length}</span></h2>
        {summary.units.length === 0 ? <p className="engine-empty">{t('unitsEmpty')}</p> : (
          <div className="engine-table-wrap"><table className="engine-table">
            <thead><tr><th>{t('rank')}</th><th>{t('unit')}</th><th>{t('target')}</th><th>{t('actual')}</th><th>{t('rate')}</th></tr></thead>
            <tbody>{summary.units.map(u => (
              <tr key={u.unitId} data-home-unit={u.unitId}>
                <td>{u.rank}</td><td>{u.name}</td><td>{numberText(locale, u.target, 2)}</td><td>{numberText(locale, u.actual, 2)}</td>
                <td>{u.rate === null ? '-' : `${numberText(locale, u.rate, 1)}%`}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      <p className="engine-home-links">
        <button type="button" className="engine-link" data-home-go="visits" onClick={() => go({ kind: 'visits' })}>{t('visits')}</button>
        <button type="button" className="engine-link" data-home-go="targets" onClick={() => go({ kind: 'list', object: 'sales_target' })}>{t('targets')}</button>
      </p>
    </div>
  );
}

export function HomeBoard({ client, locale, go }: { client: InsightClient; locale: string; go(place: InsightPlace): void }) {
  const [type, setType] = useState<'MONTH' | 'QUARTER'>('MONTH');
  const model = useLoad(`home-model/${locale}`, () => client.model('sales_target', locale));
  const summary = useLoad(`home/${type}`, () => client.targets({ type }));
  const idle = useLoad('home-idle', () => client.idleAccounts({ mine: 'true', limit: '0' }));
  if (model.state === 'failed') return <p className="engine-errors" role="alert">{model.failure.code}</p>;
  if (model.state !== 'ready') return <p role="status">…</p>;
  if (summary.state === 'failed') return <p className="engine-errors" role="alert">{errorText(model.data, summary.failure.code)}</p>;
  if (summary.state !== 'ready') return <p role="status">{model.data.texts['engine.loading'] ?? '…'}</p>;
  return <HomeView model={model.data} locale={locale} summary={summary.data} idle={idle.state === 'ready' ? idle.data : undefined} type={type} onType={setType} go={go} />;
}
