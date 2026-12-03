// Record names (F11-2): the text field an object names its records by (object.json `titleField`), for pickers and labels.
import type { RuntimeModel } from '../model';

/** The canonical key of the object's title field, or undefined when the object names none (or it is gone). */
export function titleFieldOf(model: RuntimeModel, objectKey: string): string | undefined {
  const name = model.object(objectKey)?.object.titleField;
  const field = name === undefined ? undefined : model.field(objectKey, name);
  return field && field.type === 'text' && !field.deprecated ? field.key : undefined;
}

/** A record's name as shown: the title value trimmed, at most 200 characters; null when empty. */
export function titleText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text.slice(0, 200) : null;
}
