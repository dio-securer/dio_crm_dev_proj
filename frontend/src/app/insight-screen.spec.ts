// F17-5: where the home screen and the visit screens send the user.
import { describe, expect, it } from 'vitest';
import { insightPath } from './insight-screen';
import { ENGINE_HOME_PATH, ENGINE_IDLE_PATH, ENGINE_VISITS_PATH, engineApi } from './engine-route';

describe('home and visit screens (F17-5)', () => {
  it('opens records, lists, the visit statistics and the idle accounts by their addresses', () => {
    expect(insightPath({ kind: 'record', object: 'account', id: '12' })).toBe('/engine/account/12');
    expect(insightPath({ kind: 'list', object: 'sales_target' })).toBe('/engine/sales_target');
    expect(insightPath({ kind: 'visits' })).toBe(ENGINE_VISITS_PATH);
    expect(insightPath({ kind: 'idle', mine: true })).toBe(`${ENGINE_IDLE_PATH}?mine=true`);
    expect([ENGINE_HOME_PATH, ENGINE_VISITS_PATH, ENGINE_IDLE_PATH]).toEqual(['/engine/home', '/engine/visits', '/engine/visits/idle']);
  });

  it('builds the API addresses with encoded values', () => {
    expect(engineApi.visitStats({ from: '2026-12-01', grade: 'V01' })).toBe('/api/engine/visits/stats?from=2026-12-01&grade=V01');
    expect(engineApi.idleAccounts({ mine: 'true', limit: '0' })).toBe('/api/engine/visits/idle?mine=true&limit=0');
    expect(engineApi.accountVisits('7/x')).toBe('/api/engine/visits/accounts/7%2Fx/monthly');
    expect(engineApi.targets({ type: 'QUARTER' })).toBe('/api/engine/targets/summary?type=QUARTER');
  });
});
