// Texts and value display. Every text comes from the screen model (metadata terms in the user's language); a key
// without a translation is shown as the key, so a missing term is visible instead of silently blank.
import type { EngineUiModel, Failure, FieldValue, RecordLabels, UiField } from './types';

export const TEXT = {
  create: 'engine.action.new', save: 'engine.action.save', cancel: 'engine.action.cancel', edit: 'engine.action.edit', delete: 'engine.action.delete', deleteConfirm: 'engine.action.deleteConfirm', deleteYes: 'engine.action.deleteYes', back: 'engine.action.back',
  prev: 'engine.action.prev', next: 'engine.action.next', retry: 'engine.action.retry', empty: 'engine.list.empty', view: 'engine.list.view',
  page: 'engine.list.page', search: 'engine.list.search', searchGo: 'engine.list.searchGo', total: 'engine.list.total', loading: 'engine.loading', yes: 'engine.yes', no: 'engine.no', relatedEmpty: 'engine.related.empty', history: 'engine.history.title', historyEmpty: 'engine.history.empty', historyAt: 'engine.history.at', historyBy: 'engine.history.by', historyField: 'engine.history.field', historyFrom: 'engine.history.from', historyTo: 'engine.history.to', actionRun: 'engine.action.run', actionDone: 'engine.action.done', required: 'engine.form.required',
  ownerChange: 'engine.owner.change', ownerSelected: 'engine.owner.selected', pick: 'engine.list.pick', duplicates: 'engine.duplicates',
  stage: 'engine.stage.title',
  open: 'engine.list.open', cards: 'engine.list.cards', call: 'engine.call', callNow: 'engine.callNow', summary: 'engine.detail.summary', info: 'engine.detail.info',
  related: 'engine.detail.related', more: 'engine.detail.more', basic: 'engine.detail.basic', editInfo: 'engine.detail.edit', sections: 'engine.detail.sections', quick: 'engine.detail.quick',
  userSearch: 'engine.user.search', userNone: 'engine.user.none', userClear: 'engine.user.clear',
  refSearch: 'engine.ref.search', refHidden: 'engine.ref.hidden', refParentFirst: 'engine.ref.parentFirst',
  errorPrefix: 'engine.error.', unknownError: 'engine.error.UNKNOWN',
} as const;

export const textOf = (model: Pick<EngineUiModel, 'texts'>, key: string): string => model.texts[key] ?? key;
/** The message of an error code; an unknown code gets the general message followed by the code. */
/** F17-2: an object may say it its own way (`<object>.text.error.<code>`, e.g. a target that already exists for the period). */
export function errorText(model: Pick<EngineUiModel, 'texts'> & { object?: { key: string } }, code: string): string {
  const own = model.object ? model.texts[`${model.object.key}.text.error.${code}`] : undefined;
  return own ?? model.texts[`${TEXT.errorPrefix}${code}`] ?? `${textOf(model, TEXT.unknownError)} (${code})`;
}

/**
 * F11-6: how to fix a refusal: `engine.error.<code>.fix.<format>` for a field with an input format, else
 * `engine.error.<code>.fix`; `{field}` becomes the field's label. Undefined when the code has no hint.
 */
export function errorFix(model: Pick<EngineUiModel, 'texts'>, code: string, field?: Pick<UiField, 'label' | 'format'>): string | undefined {
  const base = `${TEXT.errorPrefix}${code}.fix`;
  const text = (field?.format ? model.texts[`${base}.${field.format}`] : undefined) ?? model.texts[base];
  return text?.split('{field}').join(field?.label ?? '');
}
/** The message and, when there is one, how to fix it. */
export const errorWithFix = (model: Pick<EngineUiModel, 'texts'>, code: string, field?: Pick<UiField, 'label' | 'format'>): string =>
  [errorText(model, code), errorFix(model, code, field)].filter(Boolean).join(' ');

export const fieldOf = (model: EngineUiModel, key: string): UiField | undefined => model.fields.find(f => f.key === key);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** `labels` (F11-2): the names of the records the shown record points at. */
export interface DisplayOptions { timeZone?: string; labels?: RecordLabels }
/** A stored value as the user reads it: code labels, yes / no, numbers, dates and date-times in the model's language. */
export function displayValue(model: EngineUiModel, field: UiField | undefined, value: FieldValue | undefined, options: DisplayOptions = {}): string {
  if (value === null || value === undefined || value === '') return '';
  if (!field) return String(value);
  switch (field.type) {
    case 'enum': return field.options?.find(o => o.code === value)?.label ?? String(value);
    case 'boolean': return textOf(model, value ? TEXT.yes : TEXT.no);
    case 'reference': {
      // F11-2: the record's name; a record the user cannot read is named so, never by its number.
      const names = options.labels?.[field.key];
      if (!names || !Object.prototype.hasOwnProperty.call(names, String(value))) return String(value);
      const name = names[String(value)];
      return name === null ? textOf(model, TEXT.refHidden) : name || `#${value}`;
    }
    case 'integer': case 'decimal': return typeof value === 'number' ? new Intl.NumberFormat(model.locale, { maximumFractionDigits: 18 }).format(value) : String(value);
    case 'date': {
      // A calendar day has no time zone: it is read and written as UTC so the day never shifts.
      const text = String(value), at = DAY.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(NaN);
      if (Number.isNaN(at.getTime())) return text;
      return new Intl.DateTimeFormat(model.locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(at);
    }
    case 'datetime': {
      const at = new Date(String(value));
      if (Number.isNaN(at.getTime())) return String(value);
      return new Intl.DateTimeFormat(model.locale, { dateStyle: 'medium', timeStyle: 'short', ...(options.timeZone ? { timeZone: options.timeZone } : {}) }).format(at);
    }
    default: return String(value);
  }
}

/** Anything a client threw, as a Failure. Reads the usual spellings (status / statusCode, code / errorCode, errors / details). */
export function failureOf(error: unknown): Failure {
  const e = (typeof error === 'object' && error !== null ? error : {}) as Record<string, unknown>;
  const status = [e.status, e.statusCode].find(v => typeof v === 'number') as number | undefined;
  const code = [e.code, e.errorCode].find(v => typeof v === 'string' && v !== '') as string | undefined;
  const list = [e.errors, e.details].find(Array.isArray) as unknown[] | undefined;
  const errors = (list ?? []).filter((x): x is { code: string; field?: unknown } => typeof x === 'object' && x !== null && typeof (x as { code?: unknown }).code === 'string')
    .map(x => (typeof x.field === 'string' ? { code: x.code, field: x.field } : { code: x.code }));
  return { status: status ?? 0, code: code ?? 'UNKNOWN', errors };
}
