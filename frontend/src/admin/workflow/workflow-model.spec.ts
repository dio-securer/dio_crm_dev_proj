// F4-5: the workflow table editor's pure edits and the read-only diagram layout.
import { describe, expect, it } from 'vitest';
import { addTransition, diagram, removeTransition, setTransition, startingWorkflow, toggleState } from './workflow-model';
import type { EditorModel, Workflow } from './workflow-model';

const codes = ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED'];
const model: EditorModel = { object: 'lead', states: codes.map(code => ({ code, label: code })), actions: [{ key: 'to_first_visit', label: 'First' }], fields: [{ key: 'status', type: 'enum', label: 'Status' }], canPublish: false };
const eq = (s: string) => ({ op: 'eq', field: 'status', value: s });
const lead: Workflow = { enabled: true, entity: 'lead', startState: 'NEW', states: codes, transitions: [
  { from: 'NEW', to: 'FIRST_VISIT', actionKey: 'to_first_visit', guard: eq('NEW') },
  { from: 'FIRST_VISIT', to: 'NEW', actionKey: 'revert_to_new', guard: eq('FIRST_VISIT') },
  { from: 'NEW', to: 'CONTACT_EXCLUDED', actionKey: 'exclude', guard: eq('NEW') },
  { from: 'FIRST_VISIT', to: 'CONTACT_EXCLUDED', actionKey: 'exclude', guard: eq('FIRST_VISIT') },
] };

describe('workflow editor model (F4-5)', () => {
  it('starts from the published map, or from an off map over every code', () => {
    expect(startingWorkflow({ ...model, workflow: lead })).toEqual(lead);
    expect(startingWorkflow({ ...model, workflow: lead })).not.toBe(lead);
    expect(startingWorkflow(model)).toEqual({ enabled: false, entity: 'lead', startState: 'NEW', states: codes, transitions: [] });
  });

  it('adds, changes and removes transitions; states keep the code order', () => {
    const w = addTransition(startingWorkflow(model), 'to_first_visit');
    expect(w.transitions).toEqual([{ from: 'NEW', to: 'FIRST_VISIT', actionKey: 'to_first_visit', guard: eq('NEW') }]);
    expect(setTransition(w, 0, { to: 'CONVERTED' }).transitions[0].to).toBe('CONVERTED');
    expect(removeTransition(w, 0).transitions).toEqual([]);
    const without = toggleState(w, codes, 'FIRST_VISIT');
    expect(without.states).toEqual(['NEW', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED']);
    expect(toggleState(without, codes, 'FIRST_VISIT').states).toEqual(codes);
  });

  it('draws rows by distance from the start, one arrow per pair (labels joined), back arrows marked', () => {
    const d = diagram(lead, k => k);
    const y = (s: string) => d.boxes.find(b => b.state === s)!.y;
    expect(y('NEW')).toBeLessThan(y('FIRST_VISIT'));
    expect(y('FIRST_VISIT')).toBe(y('CONTACT_EXCLUDED'));
    // Unreached states sit in a last row.
    expect(y('CONVERTED')).toBeGreaterThan(y('FIRST_VISIT'));
    expect(d.arrows.map(a => `${a.from.state}->${a.to.state}:${a.back}`).sort()).toEqual(['FIRST_VISIT->CONTACT_EXCLUDED:false', 'FIRST_VISIT->NEW:true', 'NEW->CONTACT_EXCLUDED:false', 'NEW->FIRST_VISIT:false']);
    expect(d.width).toBeGreaterThan(0);
  });
});
