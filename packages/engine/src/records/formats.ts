// Input formats of text fields (F10-1, docs/framework/design/F10-lead.md §2). Pure: the server checks with it on save and the
// screen warns with the same function before saving. Returns the value as it is stored, or undefined when it does not match.
import type { FieldFormat } from '@dio-crm/contracts/metadata';

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const PHONE_CHARS = /^[0-9+\-\s().]+$/;
const BIZNO_WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5];

function phone(text: string): string | undefined {
  if (!PHONE_CHARS.test(text)) return undefined;
  const digits = text.replace(/\D/g, '');
  if (text.trim().startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? '+' + digits : undefined;
  // Nationwide numbers of companies (1588-1234) have eight digits and no area code.
  if (digits.length === 8 && digits.startsWith('1')) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  if (digits.length < 9 || digits.length > 11) return undefined;
  // Seoul (02) has a two-digit area code; every other number a three-digit prefix.
  const head = digits.startsWith('02') ? 2 : 3;
  const rest = digits.slice(head), mid = rest.length - 4;
  return `${digits.slice(0, head)}-${rest.slice(0, mid)}-${rest.slice(mid)}`;
}

/** A Korean business registration number: ten digits whose last one is the check digit of the first nine. */
function bizno(text: string): string | undefined {
  const digits = text.replace(/[-\s]/g, '');
  if (!/^\d{10}$/.test(digits)) return undefined;
  const d = [...digits].map(Number);
  let sum = BIZNO_WEIGHTS.reduce((s, w, i) => s + w * d[i], 0);
  sum += Math.floor((5 * d[8]) / 10);
  if ((10 - (sum % 10)) % 10 !== d[9]) return undefined;
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

function url(text: string): string | undefined {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!/^https?:\/\//i.test(withScheme) || /\s/.test(withScheme)) return undefined;
  try {
    const parsed = new URL(withScheme);
    return parsed.hostname.includes('.') ? withScheme : undefined;
  } catch { return undefined; }
}

export function normalizeFormat(format: FieldFormat, value: string): string | undefined {
  const text = value.trim();
  switch (format) {
    case 'email': return EMAIL.test(text) ? text : undefined;
    case 'phone': return phone(text);
    case 'url': return url(text);
    case 'bizno': return bizno(text);
    case 'zip': return /^\d{5}$/.test(text) ? text : undefined;
    // The user id is checked against the company's users by the server (F10-3); here only its shape.
    case 'user': return text.length > 0 ? text : undefined;
    default: return undefined;
  }
}

/** True when a number lies inside the field's optional min / max. */
export function inRange(field: { min?: number; max?: number }, value: number): boolean {
  return (field.min === undefined || value >= field.min) && (field.max === undefined || value <= field.max);
}
