// F15-4..6: file kinds and latest versions, sharing, the sales material library's access, and the ERP return slips of an
// account (docs: /mnt/project-files/f15/F15-설계.md "PR 2").
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { ErpRowStore } from '../../database/crm-erp-rows';
import { recordTx } from '../../database/crm-obj-store';
import { FolderStorage } from '../../integration/file-storage/file-storage';
import { EngineErpReturns } from './engine-erp-returns';
import { EngineFiles, type ReceivedFile } from './engine-files';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n');
const LIMITS = { maxBytes: 1000, maxPerRecord: 10, dailyBytes: 100000 };
const u1 = caller('u1'), u2 = caller('u2'), priced = caller('u3', 1, { permissions: ['sales_material.price_list.read'] }), other = caller('u1', 2);
const kindsOn = () => editJson(readMetadata(), 'metadata/objects/account/object.json', d => { d.files = { enabled: true, mode: 'latest', kinds: 'contract_file_kind' }; });

async function setup(files = readMetadata()) {
  const f = await engineFixture(files);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-files-')), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-up-'));
  const api = new EngineFiles(f.api, f.db, new FolderStorage(root), LIMITS);
  const received = (name: string): ReceivedFile => {
    const p = path.join(temp, crypto.randomUUID());
    fs.writeFileSync(p, PDF);
    return { path: p, name, size: PDF.length, sha256: crypto.createHash('sha256').update(PDF).digest('hex'), head: new Uint8Array(PDF) };
  };
  return { ...f, files: api, received };
}
const errorOf = (work: Promise<unknown>) => work.then(() => undefined, e => ({ status: e.status, code: e.code }));

describe('file kinds and latest versions (F15-4)', () => {
  it('asks a kind of the group, keeps one current file per kind and the earlier ones as previous versions', async () => {
    const s = await setup(kindsOn());
    const acc = await s.api.create(u1, 'account', { name: 'Taipei Dental' });
    expect(await errorOf(s.files.upload(u1, 'account', acc.id, s.received('a.pdf')))).toEqual({ status: 400, code: 'FILE_KIND' });
    expect(await errorOf(s.files.upload(u1, 'account', acc.id, s.received('a.pdf'), 'NOPE'))).toEqual({ status: 400, code: 'FILE_KIND' });
    const first = await s.files.upload(u1, 'account', acc.id, s.received('signed-1.pdf'), 'SIGNED_CONTRACT');
    const other1 = await s.files.upload(u1, 'account', acc.id, s.received('memo.pdf'), 'OTHER');
    const second = await s.files.upload(u1, 'account', acc.id, s.received('signed-2.pdf'), 'SIGNED_CONTRACT');
    const page = await s.files.list(u1, 'account', acc.id);
    expect(page.items.map(f => f.id).sort()).toEqual([other1.id, second.id].sort());
    expect(page.previous).toEqual([expect.objectContaining({ id: first.id, kind: 'SIGNED_CONTRACT', supersededAt: expect.any(String) })]);
    expect(page.kinds).toEqual({ SIGNED_CONTRACT: 1, OTHER: 1 });
    // A previous version still downloads.
    expect((await s.files.download(u1, 'account', acc.id, first.id)).file.name).toBe('signed-1.pdf');
  });

  it('takes no kind where the object has none, and keeps every file without "latest"', async () => {
    const s = await setup();
    const acc = await s.api.create(u1, 'account', { name: 'Seoul' });
    expect(await errorOf(s.files.upload(u1, 'account', acc.id, s.received('a.pdf'), 'OTHER'))).toEqual({ status: 400, code: 'FILE_KIND' });
  });
});

describe('sales material library (F15-5)', () => {
  const material = (s: Awaited<ReturnType<typeof setup>>, category: string) =>
    s.api.create(u1, 'sales_material', { name: `${category} 2026`, category, language: 'en', status: 'PUBLISHED' });

  it('shows guides read-only to everyone in the company and price lists only with the permission', async () => {
    const s = await setup();
    const guide = await material(s, 'GUIDE'), price = await material(s, 'PRICE_LIST');
    expect(await s.api.get(u2, 'sales_material', guide.id)).toMatchObject({ id: guide.id, readOnly: true });
    expect(await errorOf(s.api.get(u2, 'sales_material', price.id))).toMatchObject({ status: 404 });
    expect(await s.api.get(priced, 'sales_material', price.id)).toMatchObject({ id: price.id, readOnly: true });
    expect(await errorOf(s.api.update(u2, 'sales_material', guide.id, { name: 'x' }))).toMatchObject({ status: 404 });
    expect(await errorOf(s.api.get(other, 'sales_material', guide.id))).toMatchObject({ status: 404 });
    expect((await s.api.list(u2, 'sales_material', { view: 'published' })).items.map(r => r.id)).toEqual([guide.id]);
  });

  it('records a share, and refuses one on a price list; a new upload replaces the material file', async () => {
    const s = await setup();
    const guide = await material(s, 'GUIDE'), price = await material(s, 'PRICE_LIST');
    const v1 = await s.files.upload(u1, 'sales_material', guide.id, s.received('guide-v1.pdf'));
    const v2 = await s.files.upload(u1, 'sales_material', guide.id, s.received('guide-v2.pdf'));
    const page = await s.files.list(u2, 'sales_material', guide.id);
    expect(page).toMatchObject({ canUpload: false, canShare: true, items: [{ id: v2.id }], previous: [{ id: v1.id }] });
    expect(await s.files.share(u2, 'sales_material', guide.id, v2.id)).toEqual({ id: v2.id, shared: true });
    expect((await s.files.events(u1, 'sales_material', guide.id)).items.map(e => [e.kind, e.by])).toContainEqual(['SHARE', 'u2']);
    const p = await s.files.upload(u1, 'sales_material', price.id, s.received('prices.pdf'));
    expect((await s.files.list(priced, 'sales_material', price.id)).canShare).toBe(false);
    expect(await errorOf(s.files.share(priced, 'sales_material', price.id, p.id))).toEqual({ status: 409, code: 'FILE_SHARE_OFF' });
  });
});

describe('ERP return slips of an account (F15-6)', () => {
  const row = (mov: string, sq: number, more: Record<string, string | null> = {}) => ({ key: JSON.stringify(['01', mov, String(sq)]), stamp: null, flag: null,
    data: { co_cd: '01', cust_cd: 'C100', mov_no: mov, mov_sq: String(sq), out_dt: '2026-12-01 00:00:00', itm_cd: `I${sq}`, model_cd: `M${sq}`, itm_nm: 'Implant',
      mov_qty: '-2.000000', mov_amt: '-1500.500000', rtn_bc: '10', rtn_bc_nm: '반품', rtn_pay_bc_nm: '환불', cury_bc: 'KRW', ...more } });

  /** The ERP code is filled by the ERP (read-only on screens): written straight into the row here. */
  async function setErpCode(s: Awaited<ReturnType<typeof setup>>, id: string, companyId: number) {
    const { shape } = await s.api.shapeOf('account'), scope = { companyId, actor: 'u1' };
    await s.db.transaction(async q => {
      const tx = recordTx(q, new Date()), before = (await tx.getForUpdate(shape, scope, { kind: 'all' }, Number(id)))!;
      await tx.update(shape, scope, before, { ...before.values, erp_code: 'C100' });
    });
  }
  async function erp() {
    const s = await setup();
    const acc = await s.api.create(u1, 'account', { name: 'Busan Dental' });
    await setErpCode(s, acc.id, 1);
    await s.db.transaction(q => new ErpRowStore().upsert(q, 'LEM300_CRM', [row('R1', 1), row('R1', 2, { mov_amt: '-500' }), row('R2', 1, { out_dt: '2026-12-05 00:00:00' }),
      row('S9', 1, { rtn_bc: '' }), row('R3', 1, { cust_cd: 'C200' })]));
    return { ...s, acc, returns: new EngineErpReturns(s.api, s.db) };
  }

  it('groups the slips of the account by mov_no, newest first, only rows with a return kind', async () => {
    const s = await erp();
    const view = await s.returns.list(u1, s.acc.id);
    expect(view).toMatchObject({ enabled: true, erpCode: 'C100' });
    expect(view.items.map(i => [i.movNo, i.lines, i.quantity, i.amount])).toEqual([['R2', 1, '-2', '-1500.5'], ['R1', 2, '-4', '-2000.5']]);
    expect((await s.returns.lines(u1, s.acc.id, 'R1')).items.map(l => l.itemCode)).toEqual(['I1', 'I2']);
    expect(await errorOf(s.returns.lines(u1, s.acc.id, 'R3'))).toEqual({ status: 404, code: 'ERP_RETURN_NOT_FOUND' });
    expect(await errorOf(s.returns.list(u2, s.acc.id))).toMatchObject({ status: 404 });
  });

  it('makes one CRM record per slip for notes, with the lines copied, and finds it again', async () => {
    const s = await erp();
    const made = await s.returns.link(u1, s.acc.id, 'R1');
    expect(made).toMatchObject({ created: true, object: 'return_request' });
    const rec = await s.api.get(u1, 'return_request', made.id);
    expect(rec.values).toMatchObject({ erp_ref: 'R1', from_erp: true, kind: 'RETURN', received_on: '2026-12-01', item_count: 2 });
    expect(await s.returns.link(u1, s.acc.id, 'R1')).toEqual({ id: made.id, created: false, object: 'return_request' });
    expect((await s.returns.list(u1, s.acc.id)).items.find(i => i.movNo === 'R1')?.recordId).toBe(made.id);
  });

  it('answers nothing where the company does not read ERP returns', async () => {
    const s = await erp();
    const acc2 = await s.api.create(other, 'account', { name: 'Lisbon' });
    await setErpCode(s, acc2.id, 2);
    expect(await s.returns.list(other, acc2.id)).toMatchObject({ enabled: false, items: [] });
  });
});
