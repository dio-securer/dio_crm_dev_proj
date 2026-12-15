// F17-5: an account's visits of the last twelve months as small bars, on its detail screen. Shown when the host can read
// them and the settings name the section (`<object>.text.visitBars.title`).
import type { EngineClient, EngineUiModel } from './types';
import type { MonthlyVisits } from './insight-types';
import { textFor } from './insight-types';
import { useLoad } from './use-load';

export const showAccountVisits = (client: Pick<EngineClient, 'accountVisits'>, model: EngineUiModel): boolean =>
  Boolean(client.accountVisits && model.texts[`${model.object.key}.text.visitBars.title`]);

export function MonthlyBars({ model, data }: { model: EngineUiModel; data: MonthlyVisits }) {
  const t = textFor(model, `${model.object.key}.text.visitBars`);
  const most = Math.max(1, ...data.months.map(m => m.visits)), total = data.months.reduce((n, m) => n + m.visits, 0);
  return (
    <section className="engine-section engine-visit-bars" data-engine="account-visits">
      <h2>{t('title')} <span className="engine-count">{total}</span></h2>
      {total === 0 ? <p className="engine-empty">{t('empty')}</p> : (
        <ol className="engine-bars" aria-label={t('title')}>
          {data.months.map(m => (
            <li key={m.month} data-month={m.month} data-visits={m.visits} title={`${m.month}: ${m.visits}`}>
              <span className="engine-bar" style={{ height: `${Math.round((m.visits / most) * 100)}%` }} />
              <span className="engine-bar-label">{m.month.slice(5)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function AccountVisitsPanel({ client, model, id }: { client: EngineClient; model: EngineUiModel; id: string }) {
  const loaded = useLoad(`account-visits/${id}`, () => client.accountVisits!(id));
  return loaded.state === 'ready' ? <MonthlyBars model={model} data={loaded.data} /> : null;
}
