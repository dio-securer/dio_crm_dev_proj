// F13b-5: the send on the test database with a relay DB kept in memory. The preview changes nothing; a send writes each
// request once (contract with its payment plan, account, order lines), marks the record sent, refuses a record with an
// empty required value, keeps a failed write for the next run under the same key, and writes the ERP's answers back.
import type { AnswerRow, SendRow } from '@dio-crm/engine';
import { DEFAULT_SEND_SETTINGS } from '@dio-crm/engine';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { PublishedModels } from '../../modules/engine-api/published-model';
import { runSend } from './relay-send-run';

const OWNER = '11111111-2222-3333-4444-555555555555';
const u1 = caller(OWNER, 1, { permissions: ['contract.request', 'contract.erp_result', 'account.request', 'order.request'] });
const today = '2026-12-10';
const ON = { enabled: true, interfaces: ['IF-ERP-002', 'IF-ERP-004', 'IF-ERP-007'], forReal: true };
const OFF = { enabled: false, interfaces: [], forReal: false };

class MemoryRelay {
  readonly tables = new Map<string, Record<string, unknown>[]>();
  failNext = 0;
  async writeRequest(rows: SendRow[]): Promise<'WRITTEN' | 'ALREADY_THERE'> {
    if (this.failNext > 0) { this.failNext -= 1; throw Object.assign(new Error('deadlock'), { number: 1205 }); }
    const t = this.tables.get(rows[0].table) ?? [];
    if (t.some(r => r.U_Key === rows[0].values.U_Key)) return 'ALREADY_THERE';
    for (const r of rows) this.tables.set(r.table, [...(this.tables.get(r.table) ?? []), { ...r.values }]);
    return 'WRITTEN';
  }
  async answers(table: string, keys: readonly string[], cols: readonly string[]): Promise<AnswerRow[]> {
    return (this.tables.get(table) ?? []).filter(r => keys.includes(String(r.U_Key)))
      .map(r => Object.fromEntries(cols.map(c => [c, r[c] === undefined || r[c] === null ? null : String(r[c])])));
  }
  rows(table: string) { return this.tables.get(table) ?? []; }
}

async function setup() {
  const fx = await engineFixture(readMetadata());
  await fx.db.transaction(async q => {
    await q('CREATE TABLE IF NOT EXISTS crm_company (company_id INT PRIMARY KEY, company_code VARCHAR(20), company_name VARCHAR(100), is_active BOOLEAN NOT NULL)', {});
    await q("INSERT INTO crm_company (company_id, company_code, company_name, is_active) VALUES (1, '01', 'HQ', true), (7, 'F13X', 'Other', true) ON CONFLICT DO NOTHING", {});
    await q('CREATE TABLE IF NOT EXISTS crm_user (user_id INT PRIMARY KEY, company_id INT NOT NULL, public_id UUID NOT NULL, erp_user_code VARCHAR(50))', {});
    await q(`INSERT INTO crm_user (user_id, company_id, public_id, erp_user_code) VALUES (1, 1, '${OWNER}', 'E100') ON CONFLICT DO NOTHING`, {});
  });
  const published = new PublishedModels(fx.ports);
  const relay = new MemoryRelay();
  const send = async (switches = ON) => runSend(relay, fx.db, (await published.current())!, switches, DEFAULT_SEND_SETTINGS);
  return { ...fx, relay, send };
}

const account = (api: any) => api.create(u1, 'account', { name: 'A', hospital_name: 'H', business_no: '1234567890',
  rep_name: 'R', postal_code: '06000', address: 'a1 a2', institution_code: '12345678', start_date: '2020-03-01', tax_email: 'x@y.z',
  dental_clinic_type: 'BC505800', phone: '02-000' });
type Fx = Awaited<ReturnType<typeof setup>>;
/** An account the ERP has registered: requested, sent, answered with its customer code. */
async function registered({ api, relay, send }: Fx, code: string) {
  const a = await account(api);
  await api.action(u1, 'account', a.id, 'request_erp', {});
  await send();
  Object.assign(relay.rows('BCV100_CRM').find(r => r.sfdc_id === `DIOCRM-AC-${a.id}-1`)!, { erp_data: '1', cust_cd: code, use_yn: 'Y' });
  await send();
  return a;
}
async function requestedContract(api: any, acc: any) {
  const c = await api.create(u1, 'contract', { name: 'C', account: acc.id, contract_date: today, package_division: 'SD707100', package_type: 'SD700100',
    package_detail: 'SD702100', package_name: 'PK', product_amount: 1000, goods_amount: 0 });
  await api.create(u1, 'payment_schedule', { contract: c.id, method: 'BC527310', first_date: today, first_amount: 1000 });
  await api.action(u1, 'contract', c.id, 'request_erp', {});
  return c;
}
const count = (r: Awaited<ReturnType<Fx['send']>>, object: string) => r.find(c => c.object === object && c.companyId === 1)!;

describe('ERP send (F13b-5)', () => {
  it('previews without changing anything, then sends a contract with its payment plan once and reads the answer back', async () => {
    const fx = await setup(), { api, relay, send } = fx;
    const c = await requestedContract(api, await registered(fx, 'C001'));
    const preview = await send(OFF);
    expect(count(preview, 'contract')).toMatchObject({ action: 'WOULD_SEND', ready: 1, refused: 0, written: 0 });
    expect(relay.rows('SSF100_CRM')).toEqual([]);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ status: 'REQUESTED', integration_status: 'V01' });

    expect(count(await send(), 'contract')).toMatchObject({ action: 'SEND', ready: 1, written: 1, failed: 0 });
    const key = `DIOCRM-CT-${c.id}-1`;
    expect(relay.rows('SSF100_CRM').map(r => [r.U_Key, r.co_cd, r.cont_cust_cd, r.cont_cond_amt, r.sfdc_data, r.erp_data])).toEqual([[key, '01', 'C001', 1000, '1', '0']]);
    expect(relay.rows('SDC130_CRM').map(r => [r.U_Key, r.U_Key_SSF100, r.setl_bc, r.setl_amt])).toEqual([[`${key}-P1`, key, 'BC527310', 1000]]);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ status: 'REQUESTED', integration_status: 'V02' });
    // Sent once: the next run has nothing to send and no answer yet.
    expect(count(await send(), 'contract')).toMatchObject({ ready: 0, written: 0 });

    Object.assign(relay.rows('SSF100_CRM')[0], { erp_data: '1', cont_no: 'K-77' });
    const answered = await send();
    expect(answered.find(x => x.object === 'contract' && x.companyId === null)?.answered).toBe(1);
    expect((await api.get(u1, 'contract', c.id)).values).toMatchObject({ status: 'APPROVED', integration_status: 'V04', erp_contract_no: 'K-77' });
  });

  it('refuses a contract whose account has no ERP code: nothing goes to 158 and the contract can be requested again', async () => {
    const { api, relay, send } = await setup();
    const c = await requestedContract(api, await account(api));
    expect(count(await send(), 'contract')).toMatchObject({ ready: 0, refused: 1, written: 0 });
    expect(relay.rows('SSF100_CRM')).toEqual([]);
    const v = (await api.get(u1, 'contract', c.id)).values;
    expect(v).toMatchObject({ status: 'REJECTED', integration_status: 'V03', integration_error: 'ERP_SEND_MISSING SSF100_CRM.cont_cust_cd' });
    // Once the account is registered and the contract requested again, it goes under a new key (attempt 2).
    await api.action(u1, 'account', String(v.account), 'request_erp', {});
    await send();
    Object.assign(relay.rows('BCV100_CRM')[0], { erp_data: '1', cust_cd: 'C002' });
    await send();
    await api.action(u1, 'contract', c.id, 'request_erp', {});
    await send();
    expect(relay.rows('SSF100_CRM').map(r => r.U_Key)).toEqual([`DIOCRM-CT-${c.id}-2`]);
  });

  it('keeps a failed write for the next run under the same key', async () => {
    const fx = await setup(), { api, relay, send } = fx;
    const c = await requestedContract(api, await registered(fx, 'C001'));
    relay.failNext = 1;
    expect(count(await send(), 'contract')).toMatchObject({ ready: 1, written: 0, failed: 1, failures: ['SQL1205'] });
    expect((await api.get(u1, 'contract', c.id)).values.integration_status).toBe('V01');
    expect(count(await send(), 'contract')).toMatchObject({ ready: 1, written: 1, failed: 0 });
    expect(relay.rows('SSF100_CRM').map(r => r.U_Key)).toEqual([`DIOCRM-CT-${c.id}-1`]);
  });

  it('sends an account on request and fills its ERP code from the answer', async () => {
    const { api, relay, send } = await setup();
    const a = await account(api);
    await api.action(u1, 'account', a.id, 'request_erp', {});
    expect(count(await send(), 'account')).toMatchObject({ ready: 1, written: 1 });
    expect(relay.rows('BCV100_CRM').map(r => [r.hosp_nm, r.sal_kd, r.addr1, r.emp_no, r.sfdc_id])).toEqual([['H', 'BC505800', 'a1 a2', 'E100', `DIOCRM-AC-${a.id}-1`]]);
    Object.assign(relay.rows('BCV100_CRM')[0], { erp_data: '1', cust_cd: 'C900', use_yn: 'Y' });
    await send();
    expect((await api.get(u1, 'account', a.id)).values).toMatchObject({ integration_status: 'V04', erp_code: 'C900', erp_in_use: true });
  });

  it('sends an order line by line with the entry code and writes the order and line numbers back', async () => {
    const fx = await setup(), { api, relay, send } = fx;
    const c = await requestedContract(api, await registered(fx, 'C001'));
    await api.action(u1, 'contract', c.id, 'erp_approve', { erp_contract_no: 'K-1' });
    const o = await api.create(u1, 'order', { name: 'O', contract: c.id, account: c.values.account, order_date: today, delivery_type: 'BC9121', order_type: 'SD250100' });
    const p = await api.create(u1, 'product', { name: 'P', item_code: 'I1', model: 'M1', orderable: true });
    await api.create(u1, 'order_item', { order: o.id, product: p.id, quantity: 2, unit_price: 100 });
    await api.create(u1, 'order_item', { order: o.id, product: p.id, quantity: 1, unit_price: 100 });
    await api.action(u1, 'order', o.id, 'request_erp', {});
    expect(count(await send(), 'order')).toMatchObject({ ready: 1, written: 1 });
    expect(relay.rows('SDB100_CRM').map(r => [r.U_Seq, r.cont_no, r.itm_cd, r.so_qty, r.ent_bc, r.emp_no])).toEqual([[1, 'K-1', 'I1', 2, 'SD202960', 'E100'], [2, 'K-1', 'I1', 1, 'SD202960', 'E100']]);
    relay.rows('SDB100_CRM').forEach((r, i) => Object.assign(r, { erp_data: '1', erp_so_no: 'S-5', erp_so_sq: String(10 * (i + 1)) }));
    await send();
    expect((await api.get(u1, 'order', o.id)).values).toMatchObject({ integration_status: 'V04', erp_order_no: 'S-5' });
    const lines = (await api.list(u1, 'order_item', {})).items.map((i: any) => [i.values.line_no, i.values.erp_line_no]).sort();
    expect(lines).toEqual([[1, 10], [2, 20]]);
  });

  it('a company outside the ERP feature sends nothing', async () => {
    const { api, relay, send } = await setup();
    const other = caller(OWNER, 7, { permissions: ['contract.request'] });
    await api.create(other, 'account', { name: 'B' });
    const r = await send();
    expect(r.every(x => x.companyId !== 7)).toBe(true);
    expect(relay.rows('BCV100_CRM')).toEqual([]);
  });
});
