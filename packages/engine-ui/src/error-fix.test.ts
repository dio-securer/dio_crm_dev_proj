// How to fix a refusal (F11-6): every refusal the design names has a hint in both languages; a field's input format picks
// its own example; `{field}` becomes the field's label; a code without a hint shows the message alone.
import { describe, expect, it } from 'vitest';
import { errorFix, errorText, errorWithFix } from './text';
import { uiModel } from './testing/fixtures';

const PRIORITY = ['ACCESS_DENIED', 'RULE_REFUSED', 'BAD_FORMAT', 'PARENT_MISMATCH', 'USER_NOT_FOUND', 'APPROVAL_PENDING', 'RECORD_REFERENCED', 'NOT_IN_PARENT'];

describe('error fixes (F11-6)', () => {
  it('the named refusals say how to fix them in both languages (RULE_REFUSED by the rule\'s own message)', () => {
    for (const locale of ['ko-KR', 'en-US']) {
      const model = uiModel('lead', locale);
      for (const code of PRIORITY.filter(c => c !== 'RULE_REFUSED')) expect([code, errorFix(model, code)]).toEqual([code, expect.any(String)]);
      expect(errorText(model, 'RULE_REFUSED')).not.toContain('engine.error');
    }
  });
  it('picks the example of the field\'s format and puts the field\'s label in', () => {
    const model = uiModel('lead', 'en-US');
    expect(errorFix(model, 'BAD_FORMAT', { label: 'Phone', format: 'phone' })).toBe('For example 010-1234-5678 or 02-123-4567');
    expect(errorFix(model, 'BAD_FORMAT', { label: 'Memo' })).toBe('Enter it again in the expected format.');
    expect(errorFix(model, 'REQUIRED', { label: 'Hospital' })).toBe('Fill in Hospital.');
    expect(errorFix(model, 'NOT_FOUND')).toBeUndefined();
    expect(errorWithFix(model, 'NOT_FOUND')).toBe(errorText(model, 'NOT_FOUND'));
  });
});
