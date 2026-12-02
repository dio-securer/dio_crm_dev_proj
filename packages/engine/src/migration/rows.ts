// One old row at a time (F9-2, design §3-§4): old values -> engine values, the import check, and what to do with the row.
// Pure; the backend reads the old rows, the links and the engine records, and writes. Only the backend's migration runner
// calls importCheck: it is the one write that may put a record straight into any workflow state.
import type { RuntimeModel } from '../model';
import type { RecordValue } from '../records/types';
import { checkValue } from '../records/values';
import { activeWorkflow, STATE_FIELD } from '../records/workflow';
import { ruleEffects, rulesOf } from '../rules/effects';
import type { MigrationMap, MigrationNoteCode } from './map';
import { resolveCodes } from './codes';

export type ImportErrorCode = 'UNKNOWN_CODE' | 'TOO_LONG' | 'REQUIRED' | 'BAD_VALUE' | 'UNKNOWN_FIELD';
export interface ImportError { code: ImportErrorCode; field: string }
export type OldRow = Readonly<Record<string, unknown>>;

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function dateOf(raw: unknown): unknown {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? raw : raw.toISOString().slice(0, 10);
  return typeof raw === 'string' ? raw.trim().slice(0, 10) : raw;
}
function bitOf(raw: unknown): unknown {
  if (raw === true || raw === 1 || raw === '1') return true;
  if (raw === false || raw === 0 || raw === '0') return false;
  return raw;
}

/**
 * Old row -> engine values (not yet checked). `owners` maps an old user number to the user's public id. With `model`, old
 * text in `code` columns becomes codes (codes.ts); without it, it is left as text (and the import check refuses it).
 */
export function mapRow(map: MigrationMap, row: OldRow, owners: (oldUserId: string) => string | undefined, model?: RuntimeModel): { values: Record<string, unknown>; notes: MigrationNoteCode[] } {
  const values: Record<string, unknown> = {}, notes: MigrationNoteCode[] = [];
  for (const c of map.columns) {
    const raw = row[c.source];
    if (blank(raw)) { values[c.field] = null; continue; }
    switch (c.convert) {
      case 'text': case 'code': values[c.field] = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : raw; break;
      case 'bit': values[c.field] = bitOf(raw); break;
      case 'date': values[c.field] = dateOf(raw); break;
      case 'owner': {
        const id = owners(String(raw));
        values[c.field] = id ?? null;
        if (!id) notes.push('OWNER_UNKNOWN');
        break;
      }
    }
  }
  if (model) notes.push(...resolveCodes(model, map, values));
  if (map.linkState) {
    const stateColumn = map.columns.find(c => c.field === STATE_FIELD)?.source;
    if (stateColumn && row[stateColumn] === map.linkState.value) notes.push(map.linkState.note);
  }
  return { values, notes };
}

const CODE_OF: Record<string, ImportErrorCode> = { TOO_LONG: 'TOO_LONG', BAD_ENUM: 'UNKNOWN_CODE' };

/**
 * The import check (design §4): every value as the write check sees it (type, length, code), stored codes that are no
 * longer active still count; required fields on create; the state field must be one of the workflow's states (any of them,
 * not only the start state). Screen read-only marks and rule locks do not apply: the old row is the source. A rule's
 * "required" effect that the values miss is a note (RULE_REQUIRED), not a refusal.
 */
export function importCheck(model: RuntimeModel, objectKey: string, values: Readonly<Record<string, unknown>>):
  { ok: true; values: Record<string, RecordValue>; notes: MigrationNoteCode[] } | { ok: false; errors: ImportError[] } {
  const object = model.object(objectKey);
  if (!object) return { ok: false, errors: [{ code: 'UNKNOWN_FIELD', field: objectKey }] };
  const errors: ImportError[] = [], out: Record<string, RecordValue> = {};
  const wf = activeWorkflow(model, objectKey);
  for (const [name, raw] of Object.entries(values)) {
    const field = model.field(objectKey, name);
    if (!field || field.key !== name || field.system || field.type === 'reference') { errors.push({ code: 'UNKNOWN_FIELD', field: name }); continue; }
    if (blank(raw)) { out[name] = null; continue; }
    const codes = field.enumCodeGroup ? model.codeValues(field.enumCodeGroup).map(c => c.code) : [];
    const checked = checkValue(field, raw, codes);
    if ('error' in checked) { errors.push({ code: CODE_OF[checked.error] ?? 'BAD_VALUE', field: name }); continue; }
    if (wf && name === STATE_FIELD && !wf.states.includes(String(checked.value))) { errors.push({ code: 'UNKNOWN_CODE', field: name }); continue; }
    out[name] = checked.value;
  }
  for (const f of object.object.fields) {
    if (f.required && !f.system && blank(out[f.key]) && !errors.some(e => e.field === f.key)) errors.push({ code: 'REQUIRED', field: f.key });
  }
  if (errors.length) return { ok: false, errors };
  const required = ruleEffects(rulesOf(model, objectKey), ['DISPLAY', 'SAVE'], out).required;
  const notes: MigrationNoteCode[] = Object.keys(required).some(k => blank(out[k])) ? ['RULE_REQUIRED'] : [];
  return { ok: true, values: out, notes };
}

/** A stable text of the values (sorted keys), for the link table's hash: the same values give the same text. */
export function fingerprintOf(values: Readonly<Record<string, RecordValue>>): string {
  return JSON.stringify(Object.keys(values).sort().map(k => [k, values[k] ?? null]));
}

export type RowOutcome = 'NEW' | 'UPDATE' | 'SAME' | 'CONFLICT_EDITED' | 'CONFLICT_MISSING' | 'DELETED' | 'REFUSED';
export interface RowFacts {
  deleted: boolean;
  refused: boolean;
  /** The row's link, if it was moved before: the hash of what was moved and when. */
  link?: { hash: string; migratedAt: string };
  /** The linked engine record's last change, or undefined when it is gone. */
  recordUpdatedAt?: string;
  hash: string;
}

/** What to do with one row (design §3). A record changed in the engine after its last move is never overwritten. */
export function decideRow(f: RowFacts): RowOutcome {
  if (f.deleted) return 'DELETED';
  if (f.refused) return 'REFUSED';
  if (!f.link) return 'NEW';
  if (f.recordUpdatedAt === undefined) return 'CONFLICT_MISSING';
  if (f.link.hash === f.hash) return 'SAME';
  return Date.parse(f.recordUpdatedAt) > Date.parse(f.link.migratedAt) ? 'CONFLICT_EDITED' : 'UPDATE';
}

/** The fields whose values differ from the record's (an UPDATE writes only these). */
export function changedValues(next: Readonly<Record<string, RecordValue>>, stored: Readonly<Record<string, RecordValue>>): Record<string, RecordValue> {
  const out: Record<string, RecordValue> = {};
  for (const [k, v] of Object.entries(next)) if ((stored[k] ?? null) !== (v ?? null)) out[k] = v;
  return out;
}
