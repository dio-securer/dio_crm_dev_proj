// F16-6: the product fill on the test database: items copied from DMA100_CRM become products of the company that takes
// the ERP item master (code 01), only orderable ones are created, later changes update them, a gone item stops being
// orderable, the position means an unchanged copy is not read again, and other companies get nothing.
import { caller, engineFixture, readMetadata } from '../../test/support/engine-fixture';
import { PublishedModels } from '../modules/engine-api/published-model';
import { ErpRowStore } from './crm-erp-rows';
import { fillProducts } from './crm-product-fill';

const item = (code: string, more: Record<string, string | null> = {}) => ({ key: code, stamp: null, flag: null,
  data: { itm_cd: code, itm_nm: `Item ${code}`, model_cd: `M-${code}`, order_yn: 'Y', end_yn: 'N', st_qty: '5', ...more } });

describe('product fill from the ERP item master (F16-6)', () => {
  it('creates, updates and closes products of company 01 only, reading each change once', async () => {
    const { db, ports, api } = await engineFixture(readMetadata());
    await db.transaction(async q => {
      // The engine test database has no company table: a minimal one stands in for the real crm_company.
      await q('CREATE TABLE IF NOT EXISTS crm_company (company_id INT PRIMARY KEY, company_code VARCHAR(20), company_name VARCHAR(100), is_active BOOLEAN NOT NULL)', {});
      await q("INSERT INTO crm_company (company_id, company_code, company_name, is_active) VALUES (1, '01', 'HQ', true), (7, 'F16X', 'Other', true), (8, '02', 'Closed', false) ON CONFLICT DO NOTHING", {});
    });
    const rows = new ErpRowStore();
    await db.transaction(q => rows.upsert(q, 'DMA100_CRM', [item('A1'), item('A2', { order_yn: 'N' }), item('A3', { end_yn: 'Y' })]));
    const published = new PublishedModels(ports);
    const run = () => fillProducts(db, () => published.current());
    const first = await run();
    expect(first.map(c => [c.companyId, c.read, c.created, c.updated])).toEqual([[1, 3, 1, 0]]);
    const u1 = caller('u1');
    const list = async () => (await api.list(u1, 'product', {})).items.map(r => [r.values.item_code, r.values.orderable, r.values.discontinued, r.values.stock]);
    expect(await list()).toEqual([['A1', true, false, 5]]);
    // Nothing changed: nothing is read again.
    expect((await run())[0]).toMatchObject({ read: 0, created: 0, updated: 0 });
    await db.transaction(q => rows.upsert(q, 'DMA100_CRM', [item('A1', { st_qty: '9' }), item('A2')]));
    expect((await run())[0]).toMatchObject({ read: 2, created: 1, updated: 1 });
    await db.transaction(q => q(`UPDATE crm_erp_row SET gone_at = now() + interval '1 second' WHERE row_key = 'A1'`, {}));
    expect((await run())[0]).toMatchObject({ read: 1, updated: 1 });
    expect((await list()).sort()).toEqual([['A1', false, false, 9], ['A2', true, false, 5]]);
    expect((await api.list(caller('u1', 7), 'product', {})).items).toEqual([]);
  });
});
