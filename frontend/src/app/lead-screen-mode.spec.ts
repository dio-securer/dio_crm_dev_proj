import { describe, expect, it } from 'vitest';
import { engineLeadPath, leadScreenMode } from './lead-screen-mode';

describe('lead screen mode (F3-3)', () => {
  it('is the engine only when the deploy setting says so; anything else keeps the existing screen', () => {
    expect(leadScreenMode('engine')).toBe('engine');
    expect(leadScreenMode(' Engine ')).toBe('engine');
    for (const v of [undefined, '', 'legacy', 'true', 1, null, 'engines']) expect(leadScreenMode(v)).toBe('legacy');
  });
  it('sends /leads to the engine lead list, keeping only a safe view key', () => {
    expect(engineLeadPath('')).toBe('/engine/lead');
    expect(engineLeadPath('?view=hq_default')).toBe('/engine/lead?view=hq_default');
    expect(engineLeadPath('?view=../x')).toBe('/engine/lead');
    expect(engineLeadPath('?search=a')).toBe('/engine/lead');
  });
});
