// REQ-7: the HIRA prospects run, a process of its own next to the CRM server (like the ERP worker). Weekly, at night.
//   node dist/src/hira-worker-main.js --company <id> [--file <list.json>] [--apply]
//     reads the whole dental list of HIRA (CRM_HIRA_SERVICE_KEY, optional CRM_HIRA_API_URL) or, with --file, a saved list
//     (a JSON array of response items, or a whole response), compares it with the company's accounts and leads, and makes
//     the new clinics leads with their owner from the ERP area owner table. Without --apply it only counts (dry run).
//     CRM_HIRA_UNASSIGNED_OWNER: the login of the user who holds the unassigned leads (empty: they have no owner).
//   --area-file <rows.json>: until the ERP sends its area owner table (SDA910_CRM), the rows of a file (a JSON array of
//     rows with co_cd, sggu_cd, emp_no, main_yn, fr_dt, to_dt) are copied into crm_erp_row as the ERP worker would; the
//     ERP worker's full pass marks them gone once the real table exists without them. For trials only.
//     The report goes to .guard/hira/<company>-<time>.json. Exit code 0 on success, 1 when the run failed, 2 usage.
import './config/load-server-env';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseService } from './database/database.service';
import { PublishedModels, sqlPublishedPorts } from './modules/engine-api/published-model';
import { hiraSettingsFrom, readHiraDental } from './integration/hira/hira-api';
import { runHiraImport } from './integration/hira/hira-import';
import type { HiraReport } from './integration/hira/hira-import';
import { AREA_OWNER_TABLE } from './integration/hira/hira-assign';
import { RECEIVE_INTERFACES, rowKeyOf } from '@dio-crm/engine';
import { ErpRowStore } from './database/crm-erp-rows';
import type { MetaTransactional } from './database/crm-meta-version-store';

const WHOLE = /^-?[1-9][0-9]{0,9}$/;
export interface HiraArgs { company: number; file?: string; areaFile?: string; apply: boolean }
export function parseHiraArgs(argv: string[]): HiraArgs | { error: string } {
  let companyArg: string | undefined, file: string | undefined, areaFile: string | undefined, apply = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--company' && i + 1 < argv.length && companyArg === undefined) companyArg = argv[++i];
    else if (argv[i] === '--file' && i + 1 < argv.length && file === undefined) file = argv[++i];
    else if (argv[i] === '--area-file' && i + 1 < argv.length && areaFile === undefined) areaFile = argv[++i];
    else return { error: `unknown or repeated argument: ${argv[i]}` };
  }
  if (!companyArg || !WHOLE.test(companyArg)) return { error: '--company <id> is needed (a whole number, not 0)' };
  return { company: Number(companyArg), apply, ...(file ? { file } : {}), ...(areaFile ? { areaFile } : {}) };
}

/** A saved list: an array of items, or a response ({ response: { body: { items: { item } } } }). */
export function itemsOfFile(text: string): Record<string, unknown>[] {
  const doc = JSON.parse(text);
  if (Array.isArray(doc)) return doc;
  const item = doc?.response?.body?.items?.item;
  return item === undefined || item === null ? [] : Array.isArray(item) ? item : [item];
}

export function summaryOf(r: HiraReport): string[] {
  const kv = (m: Record<string, number>) => Object.entries(m).map(([k, n]) => `${k} ${n}`).join(', ') || '0';
  return [
    `[hira] ${r.apply ? 'run' : 'dry run'} company ${r.company}: items ${r.items}, dental clinics ${r.clinics}, skipped ${r.skipped}`,
    `  duplicates: ${kv(r.duplicate)}`,
    `  new leads ${r.created} (to check ${r.check}), refused: ${kv(r.refused)}`,
    `  assigned ${r.assigned}, unassigned: ${kv(r.unassigned)} (area owner rows in force ${r.areaRows})`,
    `  reassigned ${r.reassigned}, possibly closed ${r.closedSuspect}, back on the list ${r.reopened}`,
  ];
}

/** The trial copy of the ERP area owner rows (see --area-file), keyed as the ERP worker keys them. */
export async function copyAreaRows(db: MetaTransactional, rows: Record<string, string | null>[]): Promise<number> {
  const i = RECEIVE_INTERFACES.find(x => x.table === AREA_OWNER_TABLE);
  if (!i || !Array.isArray(rows)) throw new Error('area rows: a JSON array is needed');
  const copies = rows.map(r => ({ key: rowKeyOf(r, i.key), data: r, stamp: null, flag: r.intg_com ?? null }));
  return db.transaction(q => new ErpRowStore().upsert(q, AREA_OWNER_TABLE, copies));
}

async function main(argv: string[]): Promise<void> {
  const args = parseHiraArgs(argv);
  if ('error' in args) { console.error(`[hira] ${args.error}\nusage: hira-worker-main --company <id> [--file <list.json>] [--area-file <rows.json>] [--apply]`); process.exitCode = 2; return; }
  const db = new DatabaseService();
  try {
    const items = args.file ? itemsOfFile(fs.readFileSync(args.file, 'utf8'))
      : await readHiraDental(hiraSettingsFrom(process.env), (cl, p) => console.log(`[hira] class ${cl}: ${p.items.length} of ${p.totalCount}`));
    if (args.areaFile) console.log(`[hira] area owner rows copied: ${await copyAreaRows(db, JSON.parse(fs.readFileSync(args.areaFile, 'utf8')))}`);
    const published = new PublishedModels(sqlPublishedPorts(db));
    const started = new Date().toISOString();
    const report = await runHiraImport(db, () => published.current(), items,
      { companyId: args.company, apply: args.apply, runId: `hira-${args.company}-${started}`, unassignedOwnerLogin: process.env.CRM_HIRA_UNASSIGNED_OWNER?.trim() || undefined });
    for (const line of summaryOf(report)) console.log(line);
    const out = path.join(process.cwd(), '.guard', 'hira', `${args.company}-${started.replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify({ kind: args.file ? 'FILE' : 'HIRA_API', ...report }, null, 2)}\n`);
    console.log(`[hira] report: ${out}`);
  } catch (e) {
    const err = e as { name?: string; code?: string };
    console.error(`[hira] failed: ${err.name ?? 'Error'} ${err.code ?? ''}`.trim());
    process.exitCode = 1;
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) void main(process.argv.slice(2));
