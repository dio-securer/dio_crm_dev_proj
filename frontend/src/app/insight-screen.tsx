// F17-5: the routes of the home screen, the visit statistics and the idle accounts. They only connect: the API client,
// the app's language and the router; the screens are drawn by @dio-crm/engine-ui.
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { HomeBoard, IdleAccounts, VisitStats } from '@dio-crm/engine-ui';
import type { InsightClient, InsightPlace } from '@dio-crm/engine-ui';
import { apiGet } from '../api';
import { normalizeLocale, DEFAULT_LOCALE } from '../i18n/locale-resolver';
import { ENGINE_IDLE_PATH, ENGINE_VISITS_PATH, engineApi, enginePath } from './engine-route';

const insight: InsightClient = {
  model: (object, locale) => apiGet(engineApi.model(object, locale)),
  targets: query => apiGet(engineApi.targets(query)),
  visitStats: query => apiGet(engineApi.visitStats(query)),
  idleAccounts: query => apiGet(engineApi.idleAccounts(query)),
};

/** The address of a place the screens send the user to. */
export function insightPath(place: InsightPlace): string {
  if (place.kind === 'record') return enginePath(place.object, { mode: 'detail', id: place.id });
  if (place.kind === 'list') return enginePath(place.object, { mode: 'list' });
  if (place.kind === 'visits') return ENGINE_VISITS_PATH;
  return place.mine ? `${ENGINE_IDLE_PATH}?mine=true` : ENGINE_IDLE_PATH;
}

const useLocale = () => normalizeLocale(useTranslation().i18n.language) ?? DEFAULT_LOCALE;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function HomeScreen() {
  const go = useNavigate(), locale = useLocale();
  return <main><HomeBoard client={insight} locale={locale} go={p => go(insightPath(p))} /></main>;
}

export function VisitStatsScreen() {
  const go = useNavigate(), locale = useLocale();
  return <main><VisitStats client={insight} locale={locale} today={today()} go={p => go(insightPath(p))} /></main>;
}

export function IdleAccountsScreen() {
  const go = useNavigate(), locale = useLocale(), [search] = useSearchParams(), mine = search.get('mine') === 'true';
  return <main><IdleAccounts key={String(mine)} client={insight} locale={locale} mine={mine} go={p => go(insightPath(p))} /></main>;
}
