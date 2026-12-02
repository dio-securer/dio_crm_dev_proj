// The stage bar (F10-4): stages in order with the closing ones last, the current stage's key fields as inputs (shown as
// values when the record is locked), the guide text, and a save button.
import { describe, expect, it } from 'vitest';
import { StageBar, keyFieldsOf, stageSteps } from './StageBar';
import type { EngineUiModel } from './types';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const base = uiModel('lead');
const model: EngineUiModel = {
  ...base,
  stages: {
    field: 'status', states: ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED'], ends: ['CONTACT_EXCLUDED', 'CONVERTED'],
    details: [{ state: 'FIRST_VISIT', keyFields: ['hospital_name', 'phone', 'no_such_field'], guide: 'Visit first' }],
  },
};
const save = async () => ({ ok: true as const });
const places = (state: string) => stageSteps(model, state).map(s => `${s.state}:${s.place}`);

describe('stage bar (F10-4)', () => {
  it('passed, current and ahead in workflow order; the closing stages last, only the current one once closed', () => {
    expect(places('FIRST_VISIT')).toEqual(['NEW:passed', 'FIRST_VISIT:current', 'KEYMAN_MEETING:ahead', 'CONTACT_EXCLUDED:ahead', 'CONVERTED:ahead']);
    expect(places('CONVERTED')).toEqual(['NEW:passed', 'FIRST_VISIT:passed', 'KEYMAN_MEETING:passed', 'CONVERTED:current']);
    expect(places('UNKNOWN').every(p => p.endsWith(':ahead'))).toBe(true);
    expect(stageSteps({ ...base, stages: undefined }, 'NEW')).toEqual([]);
  });
  it('key fields of the current stage only, unknown names left out', () => {
    expect(keyFieldsOf(model, 'FIRST_VISIT').fields.map(f => f.key)).toEqual(['hospital_name', 'phone']);
    expect(keyFieldsOf(model, 'NEW').fields).toEqual([]);
  });
  it('draws the steps, the guide, inputs and a save button', () => {
    const markup = html(<StageBar model={model} record={{ id: '1', values: { status: 'FIRST_VISIT', hospital_name: 'H', phone: '010' } }} editable save={save} />);
    expect(markup).toContain('data-step="FIRST_VISIT" aria-current="step"');
    expect(markup).toContain('Visit first');
    expect(markup).toMatch(/<input[^>]*id="engine-stage-hospital_name"[^>]*value="H"/);
    expect(markup).toContain('data-stage-save');
  });
  it('a locked record shows the values without inputs or a save button', () => {
    const markup = html(<StageBar model={model} record={{ id: '1', values: { status: 'FIRST_VISIT', hospital_name: 'H', phone: '010' } }} editable={false} save={save} />);
    expect(markup).not.toContain('id="engine-stage-hospital_name"');
    expect(markup).toContain('>H<');
    expect(markup).not.toContain('data-stage-save');
  });
  it('nothing without a workflow', () => {
    expect(html(<StageBar model={{ ...model, stages: undefined }} record={{ id: '1', values: {} }} editable save={save} />)).toBe('');
  });
});
