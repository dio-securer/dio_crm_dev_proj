// F17-5: the home screen, the visit statistics, the idle accounts and an account's monthly visit bars.
import { describe, expect, it, vi } from 'vitest';
import { HomeView } from './HomeBoard';
import { VisitStatsTable } from './VisitStats';
import { IdleList } from './IdleAccounts';
import { MonthlyBars, showAccountVisits } from './AccountVisits';
import { barWidth, fill } from './insight-types';
import type { TargetSummaryView } from './insight-types';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const go = vi.fn();
const summary: TargetSummaryView = {
  period: { type: 'MONTH', from: '2026-12-01', to: '2026-12-31', days: 31, daysLeft: 22 }, basis: 'erp_sales', asOf: '2026-12-10T03:04:05.000Z',
  company: { target: 1000, actual: 330.5, rate: 33.1, targetId: '1' }, me: { userId: 'r1', target: null, actual: 0, rate: null, targetId: null },
  units: [{ unitId: 'gn', name: 'Gangnam', target: 500, actual: 200.5, rate: 40.1, rank: 1, targetId: '2' }, { unitId: 'jn', name: 'Jongno', target: 400, actual: 100, rate: 25, rank: 2, targetId: '3' }],
};

describe('home screen (F17-5)', () => {
  it('shows the company and my result against target, days left, the idle count and the unit ranking', () => {
    const markup = html(<HomeView model={uiModel('sales_target')} locale="en-US" summary={summary} type="MONTH" onType={vi.fn()} go={go}
      idle={{ days: 30, cutoff: '2026-11-10', total: 4, items: [] }} />);
    expect(markup).toContain('33.1%');
    expect(markup).toContain('22 days left');
    expect(markup).toContain('Result: ERP sales (without VAT)');
    expect(markup).toContain('ERP sales as of 2026-12-10 03:04');
    expect(markup).toMatch(/data-home-actual="company">330.5</);
    expect(markup).toMatch(/data-home-target="me">-</);
    expect(markup).toContain('No target');
    expect(markup).toMatch(/data-home-idle-count="true">4</);
    expect(all(markup, /data-home-unit="(\w+)"/g)).toEqual(['gn', 'jn']);
    expect(markup).toContain('aria-pressed="true" data-home-type="MONTH"');
  });

  it('keeps bars inside 0 to 100 and fills placeholders', () => {
    expect([barWidth(null), barWidth(-3), barWidth(40.1), barWidth(180)]).toEqual([0, 0, 40.1, 100]);
    expect(fill('{n} of {n}, {m}', { n: 2, m: 'x' })).toBe('2 of 2, x');
  });
});

describe('visit statistics and idle accounts (F17-5)', () => {
  const model = uiModel('activity');
  it('filters by period, unit and grade and lists visits per owner', () => {
    const view = { from: '2026-12-01', to: '2026-12-10', units: [{ id: 'gn', label: 'Gangnam' }], total: { visits: 3, accounts: 2, avgStay: 30, lastVisit: '2026-12-09' },
      rows: [{ owner: 'r1', ownerName: 'Kim', unitId: 'gn', visits: 2, accounts: 1, avgStay: 40, lastVisit: '2026-12-09' }, { owner: null, ownerName: null, unitId: null, visits: 1, accounts: 1, avgStay: null, lastVisit: '2026-12-02' }] };
    const markup = html(<VisitStatsTable model={model} locale="en-US" view={view} grades={[{ code: 'V01', label: 'A' }]} filter={{ from: '2026-12-01', to: '2026-12-10', unit: '', grade: '' }} onFilter={vi.fn()} go={go} />);
    expect(markup).toContain('3 visits · 2 accounts visited');
    expect(all(markup, /<option value="(\w*)"/g)).toEqual(['', 'gn', '', 'V01']);
    expect(all(markup, /data-visits-owner="(\w*)"/g)).toEqual(['r1', '']);
    expect(markup).toContain('40 min');
    expect(markup).toContain('No owner');
  });

  it('lists idle accounts with their grade name, never-visited ones marked', () => {
    const view = { days: 30, cutoff: '2026-11-10', total: 3, items: [{ id: '5', name: 'Clinic', owner: 'r1', ownerName: 'Kim', grade: 'V01', lastVisit: null, daysSince: null },
      { id: '6', name: null, owner: null, ownerName: null, grade: null, lastVisit: '2026-10-01', daysSince: 70 }] };
    const markup = html(<IdleList model={model} locale="en-US" view={view} mine grades={new Map([['V01', 'A']])} onDays={vi.fn()} go={go} />);
    expect(markup).toContain('My accounts not visited lately');
    expect(markup).toContain('3 accounts not visited for over 30 days · showing the first 2');
    expect(all(markup, /data-idle="(\d+)"/g)).toEqual(['5', '6']);
    expect(markup).toContain('Never visited');
    expect(markup).toMatch(/<td>A<\/td>/);
  });
});

describe('account visits per month (F17-5)', () => {
  const base = uiModel('account');
  const model = { ...base, texts: { ...base.texts, 'account.text.visitBars.title': 'Visits, last 12 months', 'account.text.visitBars.empty': 'No visits in the last 12 months.' } };
  it('draws twelve bars scaled to the busiest month, and only where the host and the settings have it', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, visits: i === 10 ? 4 : i === 11 ? 2 : 0 }));
    const markup = html(<MonthlyBars model={model} data={{ months }} />);
    expect(all(markup, /data-month="([\d-]+)"/g).length).toBe(12);
    expect(markup).toContain('height:100%');
    expect(markup).toContain('height:50%');
    expect(html(<MonthlyBars model={model} data={{ months: months.map(m => ({ ...m, visits: 0 })) }} />)).toContain('No visits in the last 12 months.');
    expect(showAccountVisits({ accountVisits: vi.fn() }, model)).toBe(true);
    expect(showAccountVisits({}, model)).toBe(false);
    expect(showAccountVisits({ accountVisits: vi.fn() }, uiModel('activity'))).toBe(false);
  });
});
