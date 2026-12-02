// Changing the owner of many records at once (F10-5, docs/framework/design/F10-lead.md §6): ids (at most 200) and the new
// owner. Needs the permission `<object>.owner.change`; every record goes through the same checks as one update (the row
// must stay inside the actor's access, so access is never widened), all in one transaction: one refusal and none changes.
import { canAction, validateWrite } from '@dio-crm/engine';
import type { RecordError } from '@dio-crm/engine';
import { trimAccessValues } from './access-values';
import type { Caller, EngineRecords } from './engine-records';
import { EngineApiError } from './engine-records';
import { transact, updateInTx } from './engine-writes';

export const MAX_OWNER_CHANGE = 200;
const ID = /^[1-9][0-9]{0,17}$/;

export async function changeOwners(records: EngineRecords, caller: Caller, objectKey: string, body: unknown): Promise<{ changed: number }> {
  const b = (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
  if (!ids.length || ids.length > MAX_OWNER_CHANGE || ids.some(id => !ID.test(id)) || new Set(ids).size !== ids.length || typeof b.owner !== 'string' || !b.owner.trim()) {
    throw new EngineApiError(400, 'INVALID_OWNER_CHANGE');
  }
  const opened = await records.open(caller, objectKey, 'edit');
  const actor = opened.caller.actor, permission = `${objectKey}.owner.change`;
  if (!(actor.grants ? canAction(actor.grants, permission) : actor.permissions.includes(permission))) throw new EngineApiError(403, 'ACTION_DENIED');
  const ownerField = opened.rules.find(r => r.kind === 'own')?.ownerField;
  if (!ownerField) throw new EngineApiError(400, 'NO_OWNER_FIELD');
  const valid = validateWrite(opened.current.model, objectKey, { [ownerField]: b.owner.trim() }, 'update', opened.access);
  if (!valid.ok) throw new EngineApiError(400, 'INVALID_RECORD', valid.errors);
  const sent = trimAccessValues(opened.rules, valid.values);
  return transact(records, async tx => {
    for (const id of ids) {
      try { await updateInTx(records, caller, opened, objectKey, Number(id), sent, tx); }
      catch (error) {
        // The first refusal stops all: its code and errors, with the id that failed.
        if (!(error instanceof EngineApiError)) throw error;
        const errors: RecordError[] = error.errors.length ? error.errors : [{ code: error.code as RecordError['code'] }];
        throw new EngineApiError(error.status, error.code, errors.map(e => ({ ...e, record: id })));
      }
    }
    return { changed: ids.length };
  }, opened.current.check);
}
