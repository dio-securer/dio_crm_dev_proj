// F13b-4: the full pass of the ERP worker. The normal pass reads only rows after the read position, so it cannot see rows
// the ERP deleted from the relay DB, nor rows written with an old stamp. The full pass reads every key of a receive table
// (key columns only), marks the CRM copies it saw, marks the others gone (gone_at, the row is kept) and counts the keys
// the copy lacks. Only reads the relay DB. Records the run: rows_read = keys seen, rows_written = rows marked gone.
import { RECEIVE_INTERFACES, rowKeyOf } from '@dio-crm/engine';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { ErpSyncStore } from '../../database/crm-erp-sync';
import type { RelayDb, RelayRow } from './relay-db.tsql';

export interface FullPassOptions { owner: string; leaseMs: number; batch: number; tables?: string[] }
export interface FullPassResult { table: string; seen: number; gone: number; missing: number; error: string | null }
type Relay = Pick<RelayDb, 'columns' | 'readSince'>;

const codeOf = (e: unknown) => {
  const c = (e as { code?: unknown }).code;
  return typeof c === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(c) ? c : 'READ_FAILED';
};

export async function reconcile(relay: Relay, crm: MetaTransactional, o: FullPassOptions): Promise<FullPassResult[]> {
  const sync = new ErpSyncStore(), rows = new ErpRowStore();
  const all = await relay.columns();
  const results: FullPassResult[] = [];
  for (const i of RECEIVE_INTERFACES.filter(x => !o.tables || o.tables.includes(x.table))) {
    if (i.optional && !all.some(c => c.table.toLowerCase() === i.table.toLowerCase())) continue;
    const started = new Date();
    const state = await crm.transaction(q => sync.claim(q, i.table, o.owner, o.leaseMs));
    if (!state) { results.push({ table: i.table, seen: 0, gone: 0, missing: 0, error: 'LEASED' }); continue; }
    const keyCols = i.key.map(k => all.find(c => c.table.toLowerCase() === i.table.toLowerCase() && c.column.toLowerCase() === k.toLowerCase()));
    const mark = started.getTime();
    let seen = 0, held = 0, gone = 0, error: string | null = null;
    try {
      if (keyCols.some(c => !c)) throw Object.assign(new Error('key column not on the relay'), { code: 'KEY_MISSING' });
      await relay.readSince(i.table, keyCols as NonNullable<(typeof keyCols)[number]>[], i.stamp, null, o.batch, async (batch: RelayRow[]) => {
        const keys = batch.map(r => { const { __stamp: _s, ...data } = r; return rowKeyOf(data, i.key); });
        seen += keys.length;
        held += await crm.transaction(q => rows.markSeen(q, i.table, keys, mark));
      });
      gone = await crm.transaction(q => rows.markGone(q, i.table, mark));
    } catch (e) {
      error = codeOf(e);
    }
    await crm.transaction(async q => {
      await sync.recordRun(q, { interfaceKey: i.table, owner: o.owner, started, finished: new Date(), read: seen, written: gone, errorCode: error });
      await sync.release(q, i.table, o.owner);
    });
    results.push({ table: i.table, seen, gone, missing: error ? 0 : seen - held, error });
  }
  return results;
}
