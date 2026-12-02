// The screen's copy of the format check must answer like the engine's (F10-1): the same samples through both.
import { describe, expect, it } from 'vitest';
import { inRange as engineRange, normalizeFormat as engineFormat } from '@dio-crm/engine';
import { inRange, normalizeFormat } from './formats';

const SAMPLES = ['', ' ', 'a@dio.com', 'a@dio', 'a b@dio.com', '010-1234-5678', '01012345678', '02-123-4567', '0212345678', '1588-1234',
  '+82 10 1234 5678', '12-34', 'abc', 'dio.co.kr', 'https://dio.co.kr/x', 'http://localhost', 'ftp://dio.co.kr', '123-45-67890',
  '1234567890', '220-81-62517', '2208162517', '12345', '1234', '123456', '  user-1  '];

describe('format check: the screen copy matches the engine', () => {
  it('every format gives the same answer for every sample', () => {
    for (const format of ['email', 'phone', 'url', 'bizno', 'zip', 'user'] as const)
      for (const s of SAMPLES) expect([format, s, normalizeFormat(format, s)]).toEqual([format, s, engineFormat(format, s)]);
  });
  it('ranges agree', () => {
    for (const f of [{}, { min: 0 }, { max: 100 }, { min: 0, max: 100 }]) for (const n of [-1, 0, 50, 100, 101]) expect(inRange(f, n)).toBe(engineRange(f, n));
  });
});
