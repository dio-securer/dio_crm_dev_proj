// Checks of engine action steps (F3-6, docs/framework/design/F3-conversion.md): every object, field, input and earlier
// step a step names must exist, and a value must fit the field it fills. A01..A04.
import { ActionInput, ActionValueSource, EngineAction } from './schemas';
import { Context, at, checkLabel, useField } from './context';

/** The record id a source gives (self, a step, an input), as `object` or undefined when it is not a record id. */
function sourceObject(ctx: Context, entity: string, action: EngineAction, steps: Map<string, string>, src: ActionValueSource): string | undefined {
  if (src.from === 'step') return steps.get(src.step);
  if (src.from === 'record') return entity;
  if (src.from === 'input') return action.inputs?.find(i => i.key === src.input)?.referenceObject ?? (src.otherwise ? sourceObject(ctx, entity, action, steps, src.otherwise) : undefined);
  if (src.from === 'self') return ctx.objects.get(entity)?.object.fields.find(f => f.key === src.field)?.referenceObject;
  return undefined;
}

function checkSource(ctx: Context, entity: string, action: EngineAction, done: Map<string, string>, src: ActionValueSource, path: string): void {
  if (src.from === 'self') useField(ctx, entity, src.field, `${path}/field`);
  else if (src.from === 'step' && !done.has(src.step)) ctx.add('A02_ACTION_UNKNOWN_STEP', `${path}/step`, { step: src.step });
  else if (src.from === 'input') {
    if (!action.inputs?.some(i => i.key === src.input)) ctx.add('A01_ACTION_UNKNOWN_INPUT', `${path}/input`, { input: src.input });
    if (src.otherwise) checkSource(ctx, entity, action, done, src.otherwise, `${path}/otherwise`);
  }
}

function checkValues(ctx: Context, entity: string, target: string, action: EngineAction, done: Map<string, string>, values: Record<string, ActionValueSource>, path: string): void {
  const ob = ctx.objects.get(target);
  if (!ob) return;
  for (const [field, src] of Object.entries(values)) {
    const p = `${path}/values/${field}`;
    if (!useField(ctx, target, field, p)) continue;
    const def = ob.object.fields.find(f => f.key === field);
    if (def?.system) { ctx.add('A04_ACTION_SYSTEM_FIELD', p, { field }); continue; }
    checkSource(ctx, entity, action, done, src, p);
    const given = sourceObject(ctx, entity, action, done, src);
    const fromStep = src.from === 'step' || src.from === 'record' || (src.from === 'input' && src.otherwise?.from === 'step');
    if (def?.type === 'reference' && given !== undefined && given !== def.referenceObject) ctx.add('A03_ACTION_VALUE_TYPE', p, { field, expected: def.referenceObject ?? '-', given });
    else if (def && def.type !== 'reference' && fromStep) ctx.add('A03_ACTION_VALUE_TYPE', p, { field, expected: def.type, given: given ?? 'id' });
  }
}

/** `within` (F11-1): both inputs are references, and the record's `field` points at what the other input picks. */
function checkWithin(ctx: Context, action: EngineAction, input: ActionInput, path: string): void {
  const within = input.within!, other = action.inputs?.find(x => x.key === within.input);
  const field = input.referenceObject ? ctx.objects.get(input.referenceObject)?.object.fields.find(f => f.key === within.field) : undefined;
  const reason = input.type !== 'reference' ? 'not a reference input'
    : !other ? `no input ${within.input}`
      : other.type !== 'reference' || other === input ? `${within.input} is not another reference input`
        : field?.type !== 'reference' ? `${input.referenceObject}.${within.field} is not a reference field`
          : field.referenceObject !== other.referenceObject ? `${input.referenceObject}.${within.field} does not point at ${other.referenceObject}` : '';
  if (reason) ctx.add('A06_ACTION_WITHIN', path, { input: input.key, reason });
}

export function checkActionSteps(ctx: Context, entity: string, action: EngineAction, path: string): void {
  (action.inputs ?? []).forEach((input, i) => {
    const p = `${path}/inputs${at(input.key, i)}`;
    checkLabel(ctx, input.labelKey, `${p}/labelKey`);
    if (input.type === 'reference' && (!input.referenceObject || !ctx.objects.has(input.referenceObject))) ctx.add('R06_UNKNOWN_REFERENCE_OBJECT', `${p}/referenceObject`, { entity: input.referenceObject ?? '-' });
    if (input.within) checkWithin(ctx, action, input, `${p}/within`);
    if (input.commonCode !== undefined) { if (input.type !== 'enum' || input.codeGroup !== undefined) ctx.add('R10_OPTION_NOT_ALLOWED', `${p}/commonCode`, { field: input.key, type: input.type, option: 'commonCode' }); }
    else if ((input.type === 'enum') !== (input.codeGroup !== undefined) || (input.codeGroup !== undefined && !(ctx.bundle.codes?.groups ?? []).some(g => g.key === input.codeGroup)))
      ctx.add('R05_UNKNOWN_CODE_GROUP', `${p}/codeGroup`, { group: input.codeGroup ?? '-' });
  });
  const done = new Map<string, string>();
  (action.steps ?? []).forEach((step, i) => {
    const p = `${path}/steps${at(step.key, i)}`;
    if (done.has(step.key) || step.key === 'self') ctx.add('R08_DUPLICATE_KEY', `${p}/key`, { key: step.key, kind: 'step' });
    const target = step.kind === 'create' ? step.object : entity;
    if (step.kind === 'create') {
      if (!ctx.objects.has(step.object)) ctx.add('R01_UNKNOWN_ENTITY', `${p}/object`, { entity: step.object });
      if (step.onlyIfEmpty !== undefined && !action.inputs?.some(x => x.key === step.onlyIfEmpty)) ctx.add('A01_ACTION_UNKNOWN_INPUT', `${p}/onlyIfEmpty`, { input: step.onlyIfEmpty });
      if (step.skipIf !== undefined) {
        const skip = action.inputs?.find(x => x.key === step.skipIf);
        if (!skip) ctx.add('A01_ACTION_UNKNOWN_INPUT', `${p}/skipIf`, { input: step.skipIf });
        else if (skip.type !== 'boolean') ctx.add('A05_ACTION_SKIP_INPUT', `${p}/skipIf`, { input: step.skipIf });
      }
    }
    checkValues(ctx, entity, target, action, done, step.values, p);
    if (step.kind === 'create') done.set(step.key, step.object);
  });
}
