#!/usr/bin/env node
// F15 PR 2 real-database check (owner's PC): the sales material library, file kinds and versions, and the ERP return
// slips of an account, on the real PostgreSQL and the record tables of the synthetic company -1 (code 01 as the head office).
// A CRM admin (set "자료실 관리") publishes a guide and a price list; a sales rep outside the branch reads the guide read-only and, with the
// price-list permission of the sales set, the price list; a second upload makes the first a previous version; a share of
// the guide is recorded and one of the price list refused. For the ERP part a few LEM300_CRM rows with a made-up customer
// code are written into the ERP copy, read back as slips, a note record is made from one, and every row is deleted again.
// No row content is printed. Connection settings come from environment variables only; the password is never printed.
//
// Windows PowerShell (as run-f15-check.mjs):  pnpm build; node scripts/meta-db/run-f15b-check.mjs
// Result: .guard/real-db/f15b-check-<time>.json (kind REAL, verdict PASS or FAIL). Exit code 0 only on PASS.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, deleteCreated, dist, expectCode, finish, must, openCheck, same, stepper } from './check-common.mjs';

const ACTOR = 'f15b-real-db-check';
const HQ = '01';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n');

async function main() {
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  const ctx = { steps }, created = [];
  const add = (object, id) => { created.push([object, id]); return id; };
  const cust = `F15CHK${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15b-files-'));
  let erpWritten = false;
  try {
    const { api, people, who } = await openCheck(step, secrets, ctx, { actor: ACTOR, note: 'F15 PR 2 check: repository metadata' });
    const { EngineFiles } = dist('modules/engine-api/engine-files.js');
    const { EngineErpReturns } = dist('modules/engine-api/engine-erp-returns.js');
    const { FolderStorage } = dist('integration/file-storage/file-storage.js');
    const { ErpRowStore } = dist('database/crm-erp-rows.js');
    const { recordTx } = dist('database/crm-obj-store.js');
    const files = new EngineFiles(api, ctx.db, new FolderStorage(root), { maxBytes: 100000, maxPerRecord: 10, dailyBytes: 1000000 });
    const returns = new EngineErpReturns(api, ctx.db);
    const as = (user, role) => ({ ...who(user, role), companyCode: HQ });
    const manager = as(people.head, 'CRM_ADMIN'), rep = as(people.rep, 'SALES_REP'), outsider = as(people.outsider, 'SALES_REP');
    const received = name => {
      const p = path.join(root, `${crypto.randomUUID()}.up`);
      fs.writeFileSync(p, PDF);
      return { path: p, name, size: PDF.length, sha256: crypto.createHash('sha256').update(PDF).digest('hex'), head: new Uint8Array(PDF) };
    };

    const mats = await step('a CRM admin publishes a guide and a price list', async () => {
      const make = async category => add('sales_material', (await api.create(manager, 'sales_material', { name: `F15b ${category} ${started}`, category, language: 'en', status: 'PUBLISHED' })).id);
      return { guide: await make('GUIDE'), price: await make('PRICE_LIST') };
    });
    await step('a rep outside the branch reads both read-only (the sales set holds the price-list permission), and edits neither', async () => {
      same((await api.get(outsider, 'sales_material', mats.guide)).readOnly, true, 'guide');
      same((await api.get(outsider, 'sales_material', mats.price)).readOnly, true, 'price list');
      await expectCode(() => api.update(outsider, 'sales_material', mats.guide, { name: 'x' }), 403, 'OBJECT_ACCESS_DENIED');
    });
    await step('a second upload makes the first a previous version; the rep shares the guide, not the price list', async () => {
      const v1 = await files.upload(manager, 'sales_material', mats.guide, received('guide-v1.pdf'));
      const v2 = await files.upload(manager, 'sales_material', mats.guide, received('guide-v2.pdf'));
      const page = await files.list(outsider, 'sales_material', mats.guide);
      same([page.items.map(f => f.id), (page.previous ?? []).map(f => f.id), page.canUpload, page.canShare], [[v2.id], [v1.id], false, true], 'versions');
      same(await files.share(outsider, 'sales_material', mats.guide, v2.id), { id: v2.id, shared: true }, 'share');
      const p = await files.upload(manager, 'sales_material', mats.price, received('prices.pdf'));
      await expectCode(() => files.share(outsider, 'sales_material', mats.price, p.id), 409, 'FILE_SHARE_OFF');
    });
    const acc = await step('an account with a made-up ERP code (written by the server, read-only on screens)', async () => {
      const id = add('account', (await api.create(rep, 'account', { name: `F15b account ${started}` })).id);
      const { shape } = await api.shapeOf('account'), scope = { companyId: COMPANY, actor: ACTOR };
      await ctx.db.transaction(async q => {
        const tx = recordTx(q, new Date()), before = await tx.getForUpdate(shape, scope, { kind: 'all' }, Number(id));
        await tx.update(shape, scope, before, { ...before.values, erp_code: cust });
      });
      return id;
    });
    await step('a contract takes a signed-contract scan as a file kind', async () => {
      const ui = await api.ui(rep, 'contract', 'ko-KR');
      same((ui.files?.kinds ?? []).map(k => k.code), ['SIGNED_CONTRACT', 'OTHER'], 'kinds');
    });
    await step('ERP return rows of that customer are read as slips (newest first, return rows only)', async () => {
      const row = (mov, sq, more = {}) => ({ key: JSON.stringify([HQ, mov, String(sq)]), stamp: null, flag: null,
        data: { co_cd: HQ, cust_cd: cust, mov_no: mov, mov_sq: String(sq), out_dt: '2026-12-01 00:00:00', itm_cd: `I${sq}`, itm_nm: 'Item', mov_qty: '-2.000000', mov_amt: '-100.000000', rtn_bc: '10', rtn_bc_nm: 'R', ...more } });
      erpWritten = true;
      await ctx.db.transaction(q => new ErpRowStore().upsert(q, 'LEM300_CRM', [row(`${cust}A`, 1), row(`${cust}A`, 2), row(`${cust}B`, 1, { out_dt: '2026-12-05 00:00:00' }), row(`${cust}C`, 1, { rtn_bc: '' })]));
      const view = await returns.list(rep, acc);
      same(view.items.map(s => [s.movNo, s.lines, s.quantity]), [[`${cust}B`, 1, '-2'], [`${cust}A`, 2, '-4']], 'slips');
    });
    await step('a note record is made once from a slip, with its lines; the slip then points at it', async () => {
      const made = await returns.link(rep, acc, `${cust}A`);
      add('return_request', made.id);
      (await api.list(rep, 'return_item', { 'ref.return_request': made.id })).items.forEach(r => add('return_item', r.id));
      same([made.created, (await api.get(rep, 'return_request', made.id)).values.erp_ref], [true, `${cust}A`], 'record');
      same((await returns.link(rep, acc, `${cust}A`)).id, made.id, 'again');
      same((await returns.list(rep, acc)).items.find(s => s.movNo === `${cust}A`)?.recordId, made.id, 'linked');
    });
  } catch {
    // The failed step is recorded by the stepper; the cleanup below still runs.
  } finally {
    if (ctx.db && erpWritten) {
      await step('delete the made-up ERP rows', async () => ctx.db.transaction(async q => {
        const r = await q(`DELETE FROM "crm_erp_row" WHERE "interface_key" = 'LEM300_CRM' AND data->>'cust_cd' = @cust`, { cust });
        return { rows: r.rowsAffected?.reduce((a, b) => a + b, 0) ?? 0 };
      })).catch(() => undefined);
    }
    if (ctx.db && created.length) await deleteCreated(step, ctx.db, created.reverse());
    if (ctx.pool) await ctx.pool.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
  finish('f15b-check', 'F15 PR 2: sales materials, file kinds and versions, ERP return slips on company -1', { steps, started, cfg: ctx.cfg, reached: 'a note record is made once from a slip, with its lines; the slip then points at it' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
