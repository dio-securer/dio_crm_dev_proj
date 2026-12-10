import { failureLine, runLoop } from './erp-worker-main';

describe('erp-worker failure line (F13b)', () => {
  it('says which side failed and its code, never the message', () => {
    expect(failureLine(Object.assign(new Error('Failed to connect to 10.0.0.1'), { name: 'ConnectionError', code: 'ESOCKET' }))).toBe('failed at the relay DB (158): ConnectionError ESOCKET');
    expect(failureLine(Object.assign(new Error('password authentication failed for user x'), { code: '28P01' }))).toBe('failed at the CRM database (PostgreSQL): Error 28P01');
    expect(failureLine(new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string'))).toBe('CRM database: CRM_DB_PASSWORD is not set');
  });
});

describe('erp-worker loop (F13b)', () => {
  it('repeats passes until stopped and keeps going after a failed pass', async () => {
    let passes = 0; const waits: number[] = []; const failures: unknown[] = [];
    const stop = { stopped: false };
    await runLoop(async () => { passes += 1; if (passes === 2) throw new Error('x'); if (passes === 3) stop.stopped = true; },
      { tickMs: 60000, stop, sleep: async ms => { waits.push(ms); }, onError: e => failures.push(e) });
    expect(passes).toBe(3);
    expect(waits).toEqual([60000, 60000]);
    expect(failures).toHaveLength(1);
  });
});
