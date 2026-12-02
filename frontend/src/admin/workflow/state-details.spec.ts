// F10-4: the key fields of each state in the workflow editor: added in order up to the limit, an empty entry left out,
// entries in the order of the states, and a state's entry gone with the state.
import { describe, expect, it } from 'vitest';
import { MAX_KEY_FIELDS, setStateDetail, stateDetailOf, toggleKeyField, toggleState } from './workflow-model';
import type { Workflow } from './workflow-model';

const codes = ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING'];
const w: Workflow = { enabled: true, entity: 'lead', startState: 'NEW', states: codes, transitions: [] };

describe('state details (F10-4)', () => {
  it('toggles key fields in order and stops at the limit', () => {
    let next = toggleKeyField(toggleKeyField(w, 'FIRST_VISIT', 'phone'), 'FIRST_VISIT', 'hospital_name');
    expect(next.stateDetails).toEqual([{ state: 'FIRST_VISIT', keyFields: ['phone', 'hospital_name'] }]);
    next = toggleKeyField(next, 'FIRST_VISIT', 'phone');
    expect(stateDetailOf(next, 'FIRST_VISIT').keyFields).toEqual(['hospital_name']);
    expect(toggleKeyField(next, 'FIRST_VISIT', 'hospital_name')).not.toHaveProperty('stateDetails');
    let full = w;
    for (let i = 0; i < MAX_KEY_FIELDS + 2; i++) full = toggleKeyField(full, 'NEW', `f${i}`);
    expect(stateDetailOf(full, 'NEW').keyFields).toHaveLength(MAX_KEY_FIELDS);
  });
  it('keeps a guide alone, orders entries by state, and drops a removed state', () => {
    let next = setStateDetail(w, { state: 'KEYMAN_MEETING', keyFields: [], guideKey: 'lead.guide.keyman' });
    next = toggleKeyField(next, 'NEW', 'phone');
    expect(next.stateDetails?.map(d => d.state)).toEqual(['NEW', 'KEYMAN_MEETING']);
    expect(setStateDetail(next, { state: 'KEYMAN_MEETING', keyFields: [], guideKey: undefined }).stateDetails).toEqual([{ state: 'NEW', keyFields: ['phone'] }]);
    expect(toggleState(next, codes, 'NEW').stateDetails).toEqual([{ state: 'KEYMAN_MEETING', keyFields: [], guideKey: 'lead.guide.keyman' }]);
  });
});
