import { describe, expect, it } from 'vitest';
import { precheck } from './precheck';
import { saveRecord } from './save';
import type { EngineClient, EngineUiModel } from './types';
import { uiModel } from './testing/fixtures';

// The contact model with an email format on `name` and a range on a made-up number field, to exercise both checks.
const base = uiModel('contact');
const model: EngineUiModel = { ...base, fields: [...base.fields.map(f => (f.key === 'name' ? { ...f, format: 'email' as const } : f)), { key: 'ratio', type: 'decimal', label: 'Ratio', required: false, system: false, readOnly: false, deprecated: false, min: 0, max: 100 }] };

describe('the format and range check before saving (F10-1)', () => {
  it('finds a wrong format and a number out of range, and ignores empty values', () => {
    expect(precheck(model, { name: 'abc', ratio: 150 })).toEqual([{ code: 'BAD_FORMAT', field: 'name' }, { code: 'OUT_OF_RANGE', field: 'ratio' }]);
    expect(precheck(model, { name: 'a@dio.com', ratio: 100 })).toEqual([]);
    expect(precheck(model, { name: '', ratio: null })).toEqual([]);
  });
  it('does not call the server when the check fails, and shows the error on the field', async () => {
    const calls: unknown[] = [];
    const c = { create: async (...a: unknown[]) => { calls.push(a); return {}; } } as unknown as EngineClient;
    const result = await saveRecord(c, model, 'create', { name: 'abc' });
    expect(calls).toEqual([]);
    expect(result).toMatchObject({ ok: false, errors: { fields: { name: [expect.any(String)] } } });
  });
});
