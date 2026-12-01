// F7-3: the screen's rule calculation runs the engine's shared case table (packages/engine/test/rule-cases.json), so the
// screen and the server decide the same; the form follows the rules (hidden, required, locked, messages), refusals show
// the rule's message, and rule-off actions are shown off.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { conditionHolds, formRuleEffects, ruleEffects } from './rules';
import { RecordForm } from './RecordForm';
import { ActionPanel } from './ActionPanel';
import { mapErrors } from './form-values';
import { formScreen, placeScreen } from './layout';
import type { EngineUiModel } from './types';
import { readRuleCases, uiModel } from './testing/fixtures';

interface Cases { conditions: { name: string; condition: unknown; values: Record<string, unknown>; holds: boolean }[]; effects: { name: string; rules: never; triggers: never; values: Record<string, unknown>; expect: unknown }[] }
const cases = readRuleCases<Cases>();

describe('rules (F7-3): the shared cases', () => {
  it('every condition', () => {
    for (const c of cases.conditions) expect(conditionHolds(c.condition, c.values), c.name).toBe(c.holds);
  });
  it('every effect merge', () => {
    for (const c of cases.effects) expect(ruleEffects(c.rules, c.triggers, c.values), c.name).toEqual(c.expect);
  });
});

describe('rules (F7-3): the form and the actions follow them', () => {
  // Korean texts (from the metadata terms) need no HTML escaping, so the rendered markup holds the message as it is.
  const model: EngineUiModel = uiModel('lead', 'ko-KR');
  const hint = (id: string) => model.rules!.find(r => r.id === id)!.message;

  it('the model has the repository rules', () => {
    expect(model.rules!.map(r => r.id)).toEqual(['converted_lock', 'keyman_name']);
  });

  it('read-only on the loaded values: a converted lead locks its basic details, with the message', () => {
    const record = { id: '1', values: { hospital_name: 'H', status: 'CONVERTED', phone: '02' } };
    const html = renderToStaticMarkup(<RecordForm model={model} mode="edit" record={record} onSubmit={() => undefined} onCancel={() => undefined} />);
    expect(html).toMatch(/id="engine-field-phone"[^>]*disabled=""/);
    expect(html).toContain(`data-rule-hint="phone"`);
    expect(html).toContain(hint('converted_lock'));
    expect(formRuleEffects(model, { status: 'NEW' }, { status: 'CONVERTED' }).readOnly.phone).toEqual(['converted_lock']);
    expect(formRuleEffects(model, { status: 'CONVERTED' }, { status: 'NEW' }).readOnly).toEqual({});
  });

  it('required on the typed values: a mobile makes the surname required', () => {
    const record = { id: '1', values: { hospital_name: 'H', status: 'NEW' } };
    const html = renderToStaticMarkup(<RecordForm model={model} mode="edit" record={record} onSubmit={() => undefined} onCancel={() => undefined} initialInput={{ keyman_mobile: '010' }} />);
    expect(html).toMatch(/id="engine-field-keyman_surname"[^>]*required=""/);
    expect(html).toContain(hint('keyman_name'));
    const plain = renderToStaticMarkup(<RecordForm model={model} mode="edit" record={record} onSubmit={() => undefined} onCancel={() => undefined} />);
    expect(plain).not.toContain('data-rule-hint="keyman_surname"');
  });

  it('a refusal by a rule is told with the rule message under its field', () => {
    const screen = formScreen(model, 'edit')!;
    const errors = mapErrors(model, placeScreen(model, screen), { status: 400, code: 'RULE_REFUSED', errors: [{ code: 'RULE_REQUIRED', field: 'keyman_surname', rule: 'keyman_name' }] });
    expect(errors.fields.keyman_surname).toEqual([hint('keyman_name')]);
  });

  it('an action a rule turns off is shown off with the message', () => {
    const withAction: EngineUiModel = { ...model, actions: [{ key: 'convert', label: 'Convert', confirm: 'Sure?', permission: 'lead.convert', inputs: [] }] };
    const html = renderToStaticMarkup(<ActionPanel model={withAction} run={async () => undefined} onDone={() => undefined} available={[]} ruleOff={[{ action: 'convert', rules: ['converted_lock'] }]} />);
    expect(html).toMatch(/data-action="convert"[^>]*data-rule-off="true"[^>]*disabled=""/);
    expect(html).toContain('data-rule-off-hint');
  });
});
