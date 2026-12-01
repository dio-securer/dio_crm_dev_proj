// F7-4: the rule editor's draft: published rules in and out unchanged, rows to conditions with typed values, messages of
// the editor's own keys, problems before staging, renames that move the message key, and the try-it rules.
import { describe, expect, it } from 'vitest';
import { conditionOf, draftOf, draftProblems, newRule, renamed, screenRulesOf, stageBody } from './rule-model';
import type { EditorField, RuleFile } from './rule-model';

const fields: EditorField[] = [
  { key: 'status', label: 'Status', type: 'enum', required: true, options: [{ code: 'NEW', label: 'New' }, { code: 'CONVERTED', label: 'Converted' }] },
  { key: 'phone', label: 'Phone', type: 'text', required: false },
  { key: 'size', label: 'Size', type: 'integer', required: false },
  { key: 'flag', label: 'Flag', type: 'boolean', required: false },
];
const lock: RuleFile = { id: 'lock', trigger: 'DISPLAY', condition: { op: 'eq', field: 'status', value: 'CONVERTED' }, effects: [{ target: 'phone', readOnly: true }], errorKey: 'lead.rule.lock' };
const name: RuleFile = { id: 'name', trigger: 'DISPLAY', condition: { op: 'not', arg: { op: 'isEmpty', field: 'phone' } }, effects: [{ target: 'size', required: true }], errorKey: 'lead.rule.name' };
const messages = { 'lead.rule.lock': { 'ko-KR': 'K', 'en-US': 'Locked' }, 'lead.rule.name': { 'ko-KR': 'K2', 'en-US': 'Name' } };

describe('rule editor model (F7-4)', () => {
  it('published rules come back unchanged, with their messages', () => {
    const drafts = [lock, name].map(r => draftOf(r, messages));
    expect(drafts[1].rows).toEqual([{ field: 'phone', op: 'notEmpty', value: '' }]);
    expect(stageBody('lead', drafts, fields)).toEqual({ rules: [lock, name], messages: { 'lead.rule.lock': { 'ko-KR': 'K', 'en-US': 'Locked' }, 'lead.rule.name': { 'ko-KR': 'K2', 'en-US': 'Name' } } });
  });

  it('rows become conditions with typed values; several rows combine by all or any', () => {
    const d = { ...newRule('lead', []), rows: [{ field: 'size', op: 'gte' as const, value: '10' }, { field: 'status', op: 'in' as const, value: 'NEW, CONVERTED' }, { field: 'flag', op: 'eq' as const, value: 'true' }], mode: 'any' as const };
    expect(conditionOf(d, fields)).toEqual({ op: 'any', args: [{ op: 'gte', field: 'size', value: 10 }, { op: 'in', field: 'status', value: ['NEW', 'CONVERTED'] }, { op: 'eq', field: 'flag', value: true }] });
  });

  it('a condition deeper than rows is kept as it is', () => {
    const deep: RuleFile = { ...lock, condition: { op: 'all', args: [{ op: 'any', args: [{ op: 'eq', field: 'status', value: 'NEW' }] }] } };
    const d = draftOf(deep, messages);
    expect(d.fixed).toEqual(deep.condition);
    expect(conditionOf(d, fields)).toEqual(deep.condition);
  });

  it('problems: bad or duplicate names, empty rows, effect kinds that do not fit the trigger, missing messages', () => {
    const a = newRule('lead', []);
    expect(draftProblems([a]).map(p => p.problem).sort()).toEqual(['condition', 'effects', 'message']);
    const good = { ...a, rows: [{ field: 'phone', op: 'isEmpty' as const, value: '' }], effects: [{ target: 'size', effect: 'required' as const }], messages: { 'ko-KR': 'k', 'en-US': 'e' } };
    expect(draftProblems([good])).toEqual([]);
    expect(draftProblems([good, good]).map(p => p.problem)).toEqual(['duplicateId']);
    expect(draftProblems([{ ...good, id: 'Bad' }]).map(p => p.problem)).toEqual(['badId']);
    expect(draftProblems([{ ...good, trigger: 'ACTION' }]).map(p => p.problem)).toEqual(['effectTrigger']);
  });

  it('a rename moves the editor-made message key; the try-it rules use the screen shape', () => {
    const a = newRule('lead', ['rule_1']);
    expect(a.id).toBe('rule_2');
    expect(renamed('lead', a, 'phone_lock').messageKey).toBe('lead.rule.phone_lock');
    const r = screenRulesOf([draftOf(lock, messages)], fields, 'en-US');
    expect(r).toEqual([{ id: 'lock', trigger: 'DISPLAY', condition: lock.condition, effects: [{ target: 'phone', effect: 'readOnly' }], message: 'Locked' }]);
  });
});
