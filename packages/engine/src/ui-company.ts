// The screen model narrowed to one company's fields (F13-3): a field whose `companyCodes` does not name the company is
// "unused" there and leaves the company's screens (fields, screen placements, list columns and sorts, rule effects, stage
// key fields). It is not a security limit: values stay stored and the API still accepts them; a required field is not
// required for a company that does not use it (validateWrite with the company code).
import { forCompany } from '@dio-crm/contracts/metadata';
import type { FieldDef } from '@dio-crm/contracts/metadata';
import type { RuntimeModel } from './model';
import type { UiModel } from './ui-model';
import { actionFeatureOn } from './records/actions';

/** Does the company use the field? A field without companyCodes is used by every company. */
export const fieldUsedBy = (field: Pick<FieldDef, 'companyCodes'>, companyCode: string | undefined): boolean => forCompany(field, companyCode);

/** The keys of the object's fields the company does not use. */
export function unusedFields(model: RuntimeModel, objectKey: string, companyCode: string | undefined): Set<string> {
  return new Set((model.object(objectKey)?.object.fields ?? []).filter(f => !fieldUsedBy(f, companyCode)).map(f => f.key));
}

/** F16-2: the actions whose feature is on for the company (`companyCodes`, `exceptCompanyCodes` of features.json). */
function actionsForCompany(ui: UiModel, model: RuntimeModel, companyCode: string | undefined): UiModel {
  const defs = model.object(ui.object.key)?.actions?.actions ?? [];
  const on = (key: string) => { const a = defs.find(d => d.key === key); return !a || actionFeatureOn(model, a, companyCode); };
  return ui.actions.every(a => on(a.key)) ? ui : { ...ui, actions: ui.actions.filter(a => on(a.key)) };
}

export function uiForCompany(given: UiModel, model: RuntimeModel, companyCode: string | undefined): UiModel {
  const ui = companyCode === undefined ? given : actionsForCompany(given, model, companyCode);
  const unused = unusedFields(model, ui.object.key, companyCode);
  if (!unused.size) return ui;
  const used = (key: string) => !unused.has(model.field(ui.object.key, key)?.key ?? key);
  const out: UiModel = {
    ...ui,
    fields: ui.fields.filter(f => used(f.key)),
    screens: ui.screens.map(s => ({ ...s, fields: s.fields.filter(f => used(f.key)) })),
    listViews: ui.listViews.map(v => ({ ...v, columns: v.columns.filter(used), sort: v.sort.filter(s => used(s.field)) })),
    rules: ui.rules?.map(r => ({ ...r, effects: r.effects.filter(e => e.effect === 'actionOff' || used(e.target)) })).filter(r => r.effects.length),
    stages: ui.stages && { ...ui.stages, details: ui.stages.details.map(d => ({ ...d, keyFields: d.keyFields.filter(used) })) },
  };
  if (!out.rules) delete out.rules;
  if (!out.stages) delete out.stages;
  return out;
}
