// Fixture of the automatic API tests: the repository metadata published through the engine's version service
// (memory store), the record store on the SQLite fake, and actors. Synthetic: no SQL Server is involved.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MetadataVersions, memoryVersionStore } from '@dio-crm/engine';
import { joinScreenChunks, screenEntryFiles } from '@dio-crm/contracts/metadata';
import type { PublishedCheck, PublishedPointer } from '../../src/database/crm-meta-published';
import { syncPublishedNames } from '../../src/database/crm-obj-name-sync';
import { applyObjectSchema } from '../../src/database/crm-obj-schema';
import { SqlObjectRecords } from '../../src/database/crm-obj-store';
import type { PeopleSource } from '../../src/database/crm-people';
import { Caller, EngineRecords } from '../../src/modules/engine-api/engine-records';
import type { OrgChartSource } from '../../src/modules/engine-api/engine-records';
import { PublishedModels } from '../../src/modules/engine-api/published-model';
import type { CommonCodeSource } from '../../src/database/crm-common-code-field';
import { testDb } from './pglite-db';

type File = { path: string; content: string };
const repo = path.resolve(__dirname, '../../..');
/**
 * The repository metadata. Without `security`, metadata/security/ (profiles, permission sets, org charts; F2-7) is left
 * out, so storage and API tests are narrowed by row access only; engine-security-metadata.spec reads it all.
 * Without `lead: 'real'`, the lead's F10-6 value checks are taken off (plainLead), so the API tests of earlier stages keep
 * their short sample values; engine-lead-f10.spec reads the lead as it is.
 */
export function readMetadata(opts: { security?: boolean; lead?: 'real' | 'plain' } = {}): File[] {
  const out: File[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else out.push({ path: rel, content: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  walk('metadata');
  const files = opts.security ? out : out.filter(f => !f.path.startsWith('metadata/security/'));
  return opts.lead === 'real' ? files : plainLead(files);
}
/**
 * The JSON file at `file` changed by `edit`. When the repository keeps it in chunks (`fields/NN.json`,
 * `screens/<screen>/NN.json`, F10-5), the chunks are joined for the edit and split again after it.
 */
export function editJson(files: File[], file: string, edit: (doc: any) => void): File[] {
  if (files.some(f => f.path === file)) return files.map(f => { if (f.path !== file) return f; const doc = JSON.parse(f.content); edit(doc); return { ...f, content: JSON.stringify(doc) }; });
  const prefix = file.replace(/\.json$/, '/');
  const chunks = files.filter(f => f.path.startsWith(prefix) && /^\d{2}\.json$/.test(f.path.slice(prefix.length))).sort((a, b) => a.path.localeCompare(b.path));
  if (!chunks.length) return files;
  const docs = chunks.map(c => JSON.parse(c.content)), others = files.filter(f => !chunks.includes(f));
  if (file.endsWith('/security/permission-sets.json')) {
    // F15-1: the permission sets in chunks: joined for the edit, each set back in its chunk (new sets in the last).
    const doc = { items: docs.flatMap(d => d.items) };
    edit(doc);
    const home = new Map<string, number>(docs.flatMap((d, i) => d.items.map((x: { key: string }) => [x.key, i] as [string, number])));
    const parts: unknown[][] = docs.map(() => []);
    for (const x of doc.items) parts[home.get(x.key) ?? parts.length - 1].push(x);
    return [...others, ...chunks.map((c, i) => ({ ...c, content: JSON.stringify({ items: parts[i] }) }))];
  }
  if (file.endsWith('/fields.json')) {
    const doc = { fields: docs.flatMap(d => d.fields) };
    edit(doc);
    const home = new Map<string, number>(docs.flatMap((d, i) => d.fields.map((x: { key: string }) => [x.key, i] as [string, number])));
    const parts: unknown[][] = docs.map(() => []);
    for (const x of doc.fields) parts[home.get(x.key) ?? parts.length - 1].push(x);
    return [...others, ...chunks.map((c, i) => ({ ...c, content: JSON.stringify({ fields: parts[i] }) }))];
  }
  const entry = joinScreenChunks(docs);
  edit(entry);
  return [...others, ...screenEntryFiles(file.split('/')[2], entry)];
}
/** Lead fields that were text before F10-6 and are choices now. */
const NOW_ENUM = ['keyman_type', 'main_system', 'sub_system', 'exclusion_reason', 'sido', 'sigungu'];
/**
 * The lead without its F10-6 value checks: no formats (phone, e-mail, business number, user), the six old text fields
 * text again, and the exclusion reason a text input again. Everything else (new fields, screens, rules) stays.
 */
export const plainLead = (files: File[]): File[] => {
  const fields = editJson(files, 'metadata/objects/lead/fields.json', doc => {
    for (const f of doc.fields) {
      delete f.format;
      if (NOW_ENUM.includes(f.key)) { f.type = 'text'; delete f.enumCodeGroup; delete f.dependsOn; }
    }
  });
  return fields.map(f => {
    if (!f.path.startsWith('metadata/objects/lead/actions/')) return f;
    const doc = JSON.parse(f.content);
    for (const a of doc.actions) for (const i of a.inputs ?? []) if (a.key === 'exclude' && i.key === 'reason') { i.type = 'text'; i.maxLength = 500; delete i.codeGroup; }
    return { ...f, content: JSON.stringify(doc) };
  });
};
export const ACCESS = 'metadata/objects/lead/access.json';
/** F13: company 1 is the head office of the repository settings (code 01, the ERP company code); others get a code of their own. */
export const companyCodeOf = (companyId: number): string => (companyId === 1 ? '01' : `TEST${companyId}`);
export const caller = (userId: string, companyId = 1, more: Partial<Caller['actor']> = {}): Caller =>
  ({ companyId, companyCode: companyCodeOf(companyId), actor: { userId, permissions: [], roles: ['BRANCH_MANAGER'], memberIds: [], unitIds: [], ...more } });
export const NOW = new Date('2026-11-28T01:02:03.000Z');

/** F13-304: the common codes of every company in the fixture: a few ERP codes of each main code the settings read. */
export const TEST_COMMON_CODES: Record<string, string[]> = {
  SD707: ['SD707100', 'SD707200'], SD700: ['SD700100', 'SD700200'], SD702: ['SD702100', 'SD702753'], BC400: ['BC400KRW', 'BC400USD'],
  BC527: ['BC527310', 'BC527320'], SD250: ['SD250100'], BC912: ['BC9121', 'BC9123'], BC505: ['BC505800'],
};
export const testCommonCodes: CommonCodeSource = {
  codes: async (_company, mains) => new Map(mains.map(m => [m, (TEST_COMMON_CODES[m] ?? []).map((code, i) => ({ code, names: { 'ko-KR': code, 'en-US': code }, active: true, order: i }))])),
};

export async function engineFixture(files: File[] | null = readMetadata(), charts?: OrgChartSource, people?: PeopleSource) {
  const db = testDb();
  // The memory version store, with the same step the SQL store takes when the pointer moves: the names of record
  // tables and columns are synchronised with the newly published files (crm-obj-name-sync.ts).
  const memory = memoryVersionStore();
  let moves = 0;
  const store: Pick<typeof memory, "transaction"> = { transaction: work => memory.transaction(tx => work({ ...tx, setPointer: async id => {
    await tx.setPointer(id);
    const files = id === undefined ? undefined : (await tx.get(id))?.files ?? [];
    await db.transaction(q => syncPublishedNames(q, files));
    moves += 1;
  } })) };
  const versions = new MetadataVersions(store, () => NOW.toISOString());
  const publish = async (f: File[]) => (await versions.publish(await versions.stage(f, 'test'), 'test')).id;
  if (files) await publish(files);
  const ports = {
    readId: async () => (await versions.published())?.id,
    readPointer: async () => { const v = await versions.published(); return v ? { id: v.id, stamp: String(moves) } : undefined; },
    readFiles: async (id: number) => { const v = await versions.published(); return v && v.id === id ? { id, files: v.files } : undefined; },
    ensureTables: (objects: any[], check?: PublishedCheck) => applyObjectSchema(db, objects, check),
    // The same check the SQL ports give, answered by the memory version store (there is no pointer row in the fake database).
    check: (expected: PublishedPointer): PublishedCheck => ({ expected, read: () => ports.readPointer(), files: async (_query, id) => (await ports.readFiles(id))?.files }),
  };
  const api = new EngineRecords(new PublishedModels(ports), new SqlObjectRecords(db), () => NOW, charts, people, testCommonCodes);
  return { db, versions, publish, api, ports };
}
export const LEAD = { hospital_name: 'H1', status: 'NEW' };
/**
 * The files with the lead workflow (F4-3) switched off, for tests of earlier stages that are about something else (search,
 * counts, views, history, the action machinery) and set lead states directly. The workflow itself is tested on, in
 * engine-lead-workflow.spec.ts and engine-workflow.spec.ts.
 */
export const leadWorkflowOff = (files: File[]): File[] =>
  editJson(leadApprovalOff(files), 'metadata/objects/lead/workflow.json', doc => { doc.enabled = false; });
export const LEAD_APPROVAL = 'metadata/objects/lead/approval.json';
/**
 * The files as F4 had them (F5-3 adds both): no lead approval.json, and the sales permission set without the revert
 * grant. For the F4 tests of the workflow itself, which run exclusion and reverts at once. Approval is tested on, in
 * engine-approval.spec.ts and engine-f5-flow.spec.ts. (A workflow that is off cannot carry approval: B01.)
 */
export const leadApprovalOff = (files: File[]): File[] => editJson(files.filter(f => f.path !== LEAD_APPROVAL), 'metadata/security/permission-sets.json', doc => {
  for (const set of doc.items) if (set.key === 'lead_sales') delete set.actions['lead.status.revert'];
});
/** The JSON document at `file`, joined from its chunks when the repository keeps it in chunks (as editJson). */
export function readJson(files: File[], file: string): any {
  let doc: unknown;
  editJson(files, file, d => { doc = structuredClone(d); });
  return doc;
}
