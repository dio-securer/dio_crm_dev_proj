// F13b: the ERP worker, a process of its own next to the CRM server. It reads the ERP relay DB ("158", SQL Server) with
// the settings CRM_ERP_RELAY_DB_* only. It writes to it only in the send with all three switches on (--send-preview below).
//   node dist/src/erp-worker-main.js --check [--out <file.json>]
//     reads the account's permissions, the server version and the real table structure, compares it with the documents
//     and prints a summary (names and counts only). Exit code 0 only on PASS.
//   node dist/src/erp-worker-main.js --once [--tables T1,T2]
//     one pass over the receive tables (F13b-3): copies the rows after each table's read position into the CRM database
//     (CRM_DB_*, crm_erp_row) and prints the counts a table. Exit code 0 only when no table failed.
//   node dist/src/erp-worker-main.js --full [--tables T1,T2]
//     the full pass (F13b-4): reads every key, marks the CRM copies gone from the relay DB (gone_at) and counts the keys
//     the copy lacks. Run it daily, or after a pause of the worker.
//   node dist/src/erp-worker-main.js --send-preview [--for-real]
//     the send (F13b-5): accounts, contracts (with their payment plan) and orders waiting for the ERP, per company. With
//     the switches off it only counts what would be written and what would be refused (a required value empty), and
//     changes nothing. Writing to 158 needs all three: CRM_ERP_SEND_ENABLED=true, the interface in CRM_ERP_SEND_INTERFACES
//     (IF-ERP-002 account, IF-ERP-004 contract, IF-ERP-007 order) and --for-real; then the ERP's answers are read back too.
//     CRM_ERP_ORDER_ENTRY_CODE sets the order entry code (default SD202960).
//   node dist/src/erp-worker-main.js --fill-products
//     F16-6: fills the product records of the companies that take the ERP item master (features.json erp_integration)
//     from the copy of DMA100_CRM: only the items changed since the last fill; new records only for items that can be
//     ordered. Prints the counts a company. --loop runs it after each pass that wrote item rows.
//   node dist/src/erp-worker-main.js --loop
//     keeps running: each minute it takes the tables that are due (the relay task list: items daily in the morning, the rest every 60-65 minutes) until Ctrl+C.
import './config/load-server-env';
import fs from 'node:fs';
import path from 'node:path';
import { RelayDb } from './integration/erp-relay/relay-db.tsql';
import { checkRelay } from './integration/erp-relay/relay-check';
import type { RelayCheckReport } from './integration/erp-relay/relay-check';
import { relaySettingsFrom } from './integration/erp-relay/relay-settings';
import { runOnce } from './integration/erp-relay/relay-worker';
import { reconcile } from './integration/erp-relay/relay-reconcile';
import { DEFAULT_SEND_SETTINGS } from '@dio-crm/engine';
import { RelayWriter } from './integration/erp-relay/relay-write.tsql';
import { runSend } from './integration/erp-relay/relay-send-run';
import { DatabaseService } from './database/database.service';
import { fillProducts } from './database/crm-product-fill';
import { PublishedModels, sqlPublishedPorts } from './modules/engine-api/published-model';

const LAG_MS = 30 * 60000, LEASE_MS = 30 * 60000, BATCH = 500;

const list = (items: string[], max = 20) => (items.length > max ? [...items.slice(0, max), `... (${items.length - max} more)`] : items);

export function summaryOf(r: RelayCheckReport): string[] {
  const p = r.permissions;
  return [
    `[erp-worker] structure check: ${r.verdict}`,
    `  server ${r.server.version} (${r.server.edition}), collation ${r.server.collation}, compatibility ${r.server.compatibility}`,
    `  account: read ${p.select}, write ${p.insert || p.update || p.delete}, execute ${p.execute}, owner ${p.owner} -> read-only ${r.readOnly}`,
    `  tables found ${r.schema.tables}, missing ${r.schema.missingTables.length}, missing columns ${r.schema.missingColumns.length}, ` +
      `extra columns ${r.schema.extraColumns.length}, other types ${r.schema.typeDiffs.length}, other NULL rules ${r.schema.nullDiffs.length}` +
      ` (already known and accepted: ${r.known})`,
    ...list(r.schema.missingTables).map(t => `  missing table ${t}`),
    ...list(r.schema.missingColumns).map(c => `  missing column ${c}`),
    ...Object.entries(r.keys).map(([t, ks]) => `  key ${t}: ${ks.map(k => `${k.primary ? 'PK' : 'UQ'}(${k.columns.join(',')})`).join(' ')}`),
    ...list(r.schema.extraColumns).map(c => `  extra column ${c}`),
    ...list(r.withoutKey).map(t => `  no key ${t}`),
    ...list(r.schema.typeDiffs.map(d => `${d.column}: ${d.expected} -> ${d.actual}`)).map(t => `  type ${t}`),
    ...r.notes.map(n => `  note: ${n}`),
  ];
}

async function check(out: string | undefined): Promise<number> {
  const settings = relaySettingsFrom(process.env);
  const db = await RelayDb.open(settings);
  try {
    const report = await checkRelay(db);
    for (const line of summaryOf(report)) console.log(line);
    const file = out ?? path.join(process.cwd(), '.guard', 'real-db', `f13b-relay-check-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ kind: 'REAL', check: 'F13b relay structure', target: settings.target, finished: new Date().toISOString(), ...report }, null, 2)}\n`);
    console.log(`[erp-worker] result: ${file}`);
    return report.verdict === 'PASS' ? 0 : 1;
  } finally {
    await db.close();
  }
}

async function once(tables: string[] | undefined): Promise<number> {
  const relay = await RelayDb.open(relaySettingsFrom(process.env));
  const crm = new DatabaseService();
  try {
    const owner = `erp-worker-${process.pid}`;
    const results = await runOnce(relay, crm, { owner, leaseMs: LEASE_MS, lagMs: LAG_MS, batch: BATCH, tables });
    for (const r of results) console.log(`[erp-worker] ${r.table}: read ${r.read}, written ${r.written}, position ${r.cursor ?? '-'}${r.error ? `, error ${r.error}` : ''}`);
    return results.some(r => r.error && r.error !== 'LEASED') ? 1 : 0;
  } finally {
    await relay.close();
    await crm.onModuleDestroy();
  }
}

async function full(tables: string[] | undefined): Promise<number> {
  const relay = await RelayDb.open(relaySettingsFrom(process.env));
  const crm = new DatabaseService();
  try {
    const results = await reconcile(relay, crm, { owner: `erp-worker-${process.pid}`, leaseMs: LEASE_MS, batch: 5000, tables });
    for (const r of results) console.log(`[erp-worker] full ${r.table}: keys ${r.seen}, gone ${r.gone}, not in copy ${r.missing}${r.error ? `, error ${r.error}` : ''}`);
    return results.some(r => r.error && r.error !== 'LEASED') ? 1 : 0;
  } finally {
    await relay.close();
    await crm.onModuleDestroy();
  }
}

async function sendPreview(forReal: boolean): Promise<number> {
  const crm = new DatabaseService();
  const switches = { enabled: process.env.CRM_ERP_SEND_ENABLED === 'true', forReal,
    interfaces: (process.env.CRM_ERP_SEND_INTERFACES ?? '').split(',').map(x => x.trim()).filter(Boolean) };
  const armed = switches.enabled && switches.forReal && switches.interfaces.length > 0;
  const entry = (process.env.CRM_ERP_ORDER_ENTRY_CODE ?? '').trim();
  const settings = { ...DEFAULT_SEND_SETTINGS, ...(/^[A-Z0-9]{1,10}$/.test(entry) ? { entryCode: entry } : {}) };
  const writer = armed ? await RelayWriter.open(relaySettingsFrom(process.env)) : undefined;
  try {
    const current = await new PublishedModels(sqlPublishedPorts(crm)).current();
    if (!current) throw new Error('SEND_NOTHING_PUBLISHED');
    console.log(`[erp-worker] send ${armed ? 'ON' : 'PREVIEW'}: switches enabled ${switches.enabled}, interfaces ${switches.interfaces.join(',') || '-'}, for real ${forReal}, order entry code ${settings.entryCode}`);
    const counts = await runSend(writer, crm, current, switches, settings);
    for (const c of counts) {
      console.log(c.companyId === null
        ? `[erp-worker]   ${c.code} ${c.object}: answers written ${c.answered}`
        : `[erp-worker]   ${c.code} ${c.object} company ${c.companyId}: ${c.action}, ready ${c.ready}, refused ${c.refused}, written ${c.written}, already on 158 ${c.already}, failed ${c.failed}${c.failures.length ? ` (${c.failures.join(',')})` : ''}`);
    }
    return counts.some(c => c.failed > 0) ? 1 : 0;
  } finally {
    await writer?.close();
    await crm.onModuleDestroy();
  }
}

/** F16-6: one product fill; prints a line a company. */
async function fillOnce(crm: DatabaseService): Promise<void> {
  const published = new PublishedModels(sqlPublishedPorts(crm));
  for (const c of await fillProducts(crm, () => published.current())) {
    console.log(`[erp-worker] products of company ${c.companyId}: read ${c.read}, created ${c.created}, updated ${c.updated}, position ${c.position ?? '-'}`);
  }
}

async function fill(): Promise<number> {
  const crm = new DatabaseService();
  try { await fillOnce(crm); return 0; } finally { await crm.onModuleDestroy(); }
}

export interface LoopOptions { tickMs: number; stop: { stopped: boolean }; sleep: (ms: number) => Promise<void>; onError: (e: unknown) => void }

/** Runs pass after pass with a pause between them; a failed pass is reported and the loop goes on. */
export async function runLoop(pass: () => Promise<void>, o: LoopOptions): Promise<void> {
  for (;;) {
    try { await pass(); } catch (e) { o.onError(e); }
    if (o.stop.stopped) return;
    await o.sleep(o.tickMs);
    if (o.stop.stopped) return;
  }
}

async function loop(): Promise<number> {
  const relay = await RelayDb.open(relaySettingsFrom(process.env));
  const crm = new DatabaseService();
  const stop = { stopped: false };
  let wake: () => void = () => undefined;
  const onSignal = () => { stop.stopped = true; wake(); };
  process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
  try {
    const owner = `erp-worker-${process.pid}`;
    await runLoop(async () => {
      const results = await runOnce(relay, crm, { owner, leaseMs: LEASE_MS, lagMs: LAG_MS, batch: BATCH, onSchedule: true });
      for (const r of results) console.log(`[erp-worker] ${new Date().toISOString()} ${r.table}: read ${r.read}, written ${r.written}${r.error ? `, error ${r.error}` : ''}`);
      if (results.some(r => r.table === 'DMA100_CRM' && r.written > 0)) await fillOnce(crm);
    }, {
      tickMs: 60000, stop,
      sleep: ms => new Promise(res => { const t = setTimeout(res, ms); wake = () => { clearTimeout(t); res(); }; }),
      onError: e => console.error(`[erp-worker] ${failureLine(e)}`),
    });
    return 0;
  } finally {
    process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal);
    await relay.close();
    await crm.onModuleDestroy();
  }
}

/** One safe line for a failure: which side failed and its code, never the driver's message (it can hold an address or row text). */
export function failureLine(e: unknown): string {
  const err = e as { name?: string; code?: string; message?: string };
  const message = err.message ?? '';
  if (/^(missing|invalid) ERP relay settings/.test(message)) return message;
  if (/client password must be a string/.test(message)) return 'CRM database: CRM_DB_PASSWORD is not set';
  const side = /^(ConnectionError|RequestError|TransactionError|PreparedStatementError)$/.test(err.name ?? '') ? 'relay DB (158)' : 'CRM database (PostgreSQL)';
  return `failed at the ${side}: ${err.name ?? 'Error'} ${err.code ?? ''}`.trim();
}

async function main(argv: string[]): Promise<void> {
  if (!['--check', '--once', '--loop', '--full', '--send-preview', '--fill-products'].includes(argv[0])) {
    console.error('usage: erp-worker-main --check [--out <file.json>] | --once [--tables T1,T2] | --full [--tables T1,T2] | --send-preview [--for-real] | --fill-products | --loop'); process.exitCode = 2; return;
  }
  const at = (name: string) => { const i = argv.indexOf(name); return i > 0 ? argv[i + 1] : undefined; };
  try {
    process.exitCode = argv[0] === '--check' ? await check(at('--out')) : argv[0] === '--fill-products' ? await fill()
      : argv[0] === '--loop' ? await loop() : argv[0] === '--send-preview' ? await sendPreview(argv.includes('--for-real'))
      : argv[0] === '--full' ? await full(at('--tables')?.split(',').filter(Boolean)) : await once(at('--tables')?.split(',').filter(Boolean));
  } catch (e) {
    // The driver's message can name the server; print only its kind and code.
    console.error(`[erp-worker] ${failureLine(e)}`);
    process.exitCode = 1;
  }
}

if (require.main === module) void main(process.argv.slice(2));
