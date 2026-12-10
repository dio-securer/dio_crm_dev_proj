// F13b-3: one pass of the ERP worker over the receive tables: per table take the lease, read the rows after the read
// position, copy them to crm_erp_row, move the position (relay-cursor.ts), record the run, give the lease back. Only reads
// the relay DB. A failure is recorded by its code (never the driver's message, which can hold row text) and the next table
// still runs.
import { minutesUntilNext, nextCursor, RECEIVE_INTERFACES, rowKeyOf } from '@dio-crm/engine';
import type { RelayColumn } from '@dio-crm/engine';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { ErpRowStore } from '../../database/crm-erp-rows';
import type { ErpRow } from '../../database/crm-erp-rows';
import { ErpSyncStore } from '../../database/crm-erp-sync';
import type { RelayDb, RelayRow } from './relay-db.tsql';

/** onSchedule: take a table only when it is due, and set its next time from its interval (the --loop mode). */
export interface PassOptions { owner: string; leaseMs: number; lagMs: number; batch: number; tables?: string[]; onSchedule?: boolean }
export interface TableResult { table: string; read: number; written: number; cursor: string | null; error: string | null }
type Relay = Pick<RelayDb, 'now' | 'columns' | 'readSince'>;

const FLAG = 'intg_com';
const codeOf = (e: unknown) => {
  const c = (e as { code?: unknown }).code;
  return typeof c === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(c) ? c : 'READ_FAILED';
};

export async function runOnce(relay: Relay, crm: MetaTransactional, o: PassOptions): Promise<TableResult[]> {
  const sync = new ErpSyncStore(), rows = new ErpRowStore();
  const interfaces = RECEIVE_INTERFACES.filter(i => !o.tables || o.tables.includes(i.table))
    .sort((a, b) => (o.tables ? o.tables.indexOf(a.table) - o.tables.indexOf(b.table) : 0));
  const all = await relay.columns();
  const results: TableResult[] = [];
  for (const i of interfaces) {
    if (i.optional && !all.some(c => c.table.toLowerCase() === i.table.toLowerCase())) continue;
    const started = new Date();
    const state = await crm.transaction(q => sync.claim(q, i.table, o.owner, o.leaseMs, o.onSchedule === true));
    if (!state) { if (!o.onSchedule) results.push({ table: i.table, read: 0, written: 0, cursor: null, error: 'LEASED' }); continue; }
    const columns: RelayColumn[] = all.filter(c => c.table.toLowerCase() === i.table.toLowerCase());
    let read = 0, written = 0, newest: string | null = null, error: string | null = null, cursor = state.cursor;
    try {
      const relayNow = await relay.now();
      await relay.readSince(i.table, columns, i.stamp, state.cursor, o.batch, async (batch: RelayRow[]) => {
        const copies: ErpRow[] = batch.map(r => {
          const { __stamp, ...data } = r;
          const stamp = __stamp ?? null;
          if (stamp && (newest === null || stamp > newest)) newest = stamp;
          const flag = Object.entries(data).find(([k]) => k.toLowerCase() === FLAG)?.[1] ?? null;
          return { key: rowKeyOf(data, i.key), data, stamp, flag };
        });
        read += batch.length;
        written += await crm.transaction(q => rows.upsert(q, i.table, copies));
      });
      cursor = nextCursor(state.cursor, newest, relayNow, o.lagMs);
      if (cursor !== null && cursor !== state.cursor) await crm.transaction(q => sync.advance(q, i.table, o.owner, cursor as string));
      await crm.transaction(q => sync.succeeded(q, i.table, o.owner));
    } catch (e) {
      error = codeOf(e);
      cursor = state.cursor;
      await crm.transaction(q => sync.failed(q, i.table, o.owner));
    }
    await crm.transaction(async q => {
      if (o.onSchedule) await sync.scheduleNext(q, i.table, o.owner, minutesUntilNext(i, new Date(), error !== null));
      await sync.recordRun(q, { interfaceKey: i.table, owner: o.owner, started, finished: new Date(), read, written, errorCode: error });
      await sync.release(q, i.table, o.owner);
    });
    results.push({ table: i.table, read, written, cursor, error });
  }
  return results;
}
