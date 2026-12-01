// The engine's own load checks of rules.json (F7, docs/framework/design/F7-rules.md §2). The metamodel check (contracts,
// R01-R10) sees the shape and the names; these see what a rule may do: tighten only. A model with one of them does not load.
import type { MetadataBundle } from '@dio-crm/contracts/metadata';

export type RuleIssueCode = 'E01_RULE_LOOSENS' | 'E02_RULE_HIDES_REQUIRED' | 'E03_RULE_SYSTEM_FIELD' | 'E04_RULE_ENGINE_ACTION';
export interface RuleIssue { code: RuleIssueCode; severity: 'error'; path: string; message: string }

const MESSAGES: Record<RuleIssueCode, string> = {
  E01_RULE_LOOSENS: 'A rule may only tighten: visible false, required true, readOnly true, actionEnabled false.',
  E02_RULE_HIDES_REQUIRED: 'A rule may not hide a field that is required by its data definition.',
  E03_RULE_SYSTEM_FIELD: 'A rule may not target a system field.',
  E04_RULE_ENGINE_ACTION: 'A rule may turn off only an engine action (an enabled action with steps).',
};

export function checkRules(bundle: MetadataBundle): RuleIssue[] {
  const out: RuleIssue[] = [];
  for (const o of bundle.objects) {
    const fields = new Map<string, { required: boolean; system: boolean }>();
    for (const f of o.object.fields) for (const name of [f.key, ...f.aliases]) fields.set(name, { required: f.required, system: !!f.system });
    const engineActions = new Set((o.actions?.actions ?? []).filter(a => a.enabled && a.steps?.length).map(a => a.key));
    (o.rules?.rules ?? []).forEach(r => r.effects.forEach((e, j) => {
      const path = `objects[${o.object.key}]/rules/rules[${r.id}]/effects[#${j}]`;
      const add = (code: RuleIssueCode) => out.push({ code, severity: 'error', path, message: MESSAGES[code] });
      if (e.visible === true || e.required === false || e.readOnly === false || e.actionEnabled === true) add('E01_RULE_LOOSENS');
      if (e.actionEnabled !== undefined) { if (!engineActions.has(e.target)) add('E04_RULE_ENGINE_ACTION'); return; }
      const f = fields.get(e.target);
      if (f?.system) add('E03_RULE_SYSTEM_FIELD');
      else if (f?.required && e.visible === false) add('E02_RULE_HIDES_REQUIRED');
    }));
  }
  return out;
}
