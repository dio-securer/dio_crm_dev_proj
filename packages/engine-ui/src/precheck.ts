// F10-1: the format and range checks the server runs on save, run before the request so the user sees them at once. The
// server still checks (a changed field or a missed check is refused there). Pure, so it is tested without React.
import { inRange, normalizeFormat } from '@dio-crm/engine';
import type { EngineUiModel, FieldValue } from './types';
import { fieldOf } from './text';

export interface PrecheckError { code: 'BAD_FORMAT' | 'OUT_OF_RANGE'; field: string }

export function precheck(model: EngineUiModel, values: Record<string, FieldValue>): PrecheckError[] {
  const out: PrecheckError[] = [];
  for (const [key, value] of Object.entries(values)) {
    const field = fieldOf(model, key);
    if (!field || value === null || value === undefined || value === '') continue;
    if (field.format && typeof value === 'string' && normalizeFormat(field.format, value) === undefined) out.push({ code: 'BAD_FORMAT', field: key });
    if (typeof value === 'number' && !inRange(field, value)) out.push({ code: 'OUT_OF_RANGE', field: key });
  }
  return out;
}
