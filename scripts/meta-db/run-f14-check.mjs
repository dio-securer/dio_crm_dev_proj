#!/usr/bin/env node
// F14 real-database check (owner's PC): record files on the real PostgreSQL and the record tables of the synthetic company -1.
// The repository metadata is published (if it is not already); account has files switched on. A sales rep creates an
// account, attaches a synthetic PDF (made here, a few bytes), lists it, downloads the same bytes, sees the events; a file
// whose content does not match its extension is refused; deleting it hides it from the list and keeps the events; the
// file tables exist with their indexes. Files go to a temporary folder that is removed at the end. Deletes, at the end,
// the records it created with their change rows and their file rows. No file name or row content is printed.
// Connection settings come from environment variables only; the password is never printed. Needs
// seed-virtual-erp-org.mjs and an APPROVED org chart snapshot (approve-org-chart.mjs), like F3-F13.
//
// Windows PowerShell (as run-f13-check.mjs):  pnpm build; node scripts/meta-db/run-f14-check.mjs
// Result: .guard/real-db/f14-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f14-real-db-check';
const PDF = Buffer.from('%PDF-1.4\n% F14 check\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const LIMITS = { maxBytes: 1024 * 1024, maxPerRecord: 50, dailyBytes: 10 * 1024 * 1024 };

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f14-check-'));
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F14 check: repository metadata' });
    const { EngineFiles } = dist('modules/engine-api/engine-files.js');
    const { FolderStorage } = dist('integration/file-storage/file-storage.js');
    const files = new EngineFiles(api, ctx.db, new FolderStorage(path.join(root, 'store')), LIMITS);
    const rep = who(people.rep, 'SALES_REP');
    const received = (name, bytes) => {
      const p = path.join(root, crypto.randomUUID());
      fs.writeFileSync(p, bytes);
      return { path: p, name, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), head: new Uint8Array(bytes.subarray(0, 512)) };
    };
    const read = async s => { const parts = []; for await (const c of s) parts.push(c); return Buffer.concat(parts); };

    const acc = await step('a sales rep creates an account; its file list is switched on and empty', async () => {
      const r = await api.create(rep, 'account', { name: `F14 check ${started}` });
      created.push(['account', r.id]);
      const list = await files.list(rep, 'account', r.id);
      same([list.enabled, list.canUpload, list.items.length], [true, true, 0], 'list');
      must(list.accept.includes('pdf'), 'pdf accepted');
      return r;
    });
    const up = await step('attach a synthetic PDF: listed, the same bytes come back, events UPLOAD and DOWNLOAD', async () => {
      const f = await files.upload(rep, 'account', acc.id, received('f14-check.pdf', PDF));
      same([f.size, f.contentType, f.canDelete], [PDF.length, 'application/pdf', true], 'file');
      same((await files.list(rep, 'account', acc.id)).items.map(i => i.id), [f.id], 'list');
      const got = await files.download(rep, 'account', acc.id, f.id);
      must((await read(got.stream)).equals(PDF), 'bytes differ');
      same((await files.events(rep, 'account', acc.id)).items.map(e => e.kind), ['DOWNLOAD', 'UPLOAD'], 'events');
      return f;
    });
    await step('a file whose content does not match its extension is refused (FILE_CONTENT)', async () => {
      await expectCode(() => files.upload(rep, 'account', acc.id, received('f14-check.pdf', Buffer.from('not a pdf'))), 400, 'FILE_CONTENT');
    });
    await step('deleting the file hides it from the list and keeps the events', async () => {
      await files.remove(rep, 'account', acc.id, up.id);
      same((await files.list(rep, 'account', acc.id)).items, [], 'list');
      same((await files.events(rep, 'account', acc.id)).items.map(e => e.kind), ['DELETE', 'DOWNLOAD', 'UPLOAD'], 'events');
    });
    await step('the file tables and the record index exist', async () => {
      const r = await ctx.db.transaction(q => q(`SELECT to_regclass('crm_record_file') IS NOT NULL AS f, to_regclass('crm_record_file_event') IS NOT NULL AS e,
        to_regclass('ix_crm_record_file_record') IS NOT NULL AS i`, {}));
      same([r.recordset[0].f, r.recordset[0].e, r.recordset[0].i], [true, true, true], 'tables');
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && created.length) {
      await step('delete the file rows and events of the records this run created', async () => {
        const live = await ctx.db.transaction(q => q("SELECT physical FROM crm_meta_obj_name WHERE scope = '' AND retired IS NULL AND name_key = 'account'", {}));
        const table = live.recordset[0]?.physical;
        const where = 'company_id = @company AND record_table = @table AND record_id = @id';
        await ctx.db.transaction(async q => {
          for (const [, id] of created) {
            const p = { company: COMPANY, table, id: Number(id) };
            await q(`DELETE FROM crm_record_file_event WHERE company_id = @company AND file_id IN (SELECT id FROM crm_record_file WHERE ${where})`, p);
            await q(`DELETE FROM crm_record_file WHERE ${where}`, p);
          }
        });
      }).catch(() => undefined);
      await deleteCreated(step, ctx.db, created);
    }
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
  finish('f14-check', 'F14 record files on company -1', { steps, started, cfg: ctx.cfg, reached: 'the file tables' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
