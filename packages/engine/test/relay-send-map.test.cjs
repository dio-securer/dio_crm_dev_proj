// F13b-5: the send column map (CRM record -> relay request rows) and the ERP's answers read back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../dist');

const base = { coCd: '01', uKey: 'DIOCRM-CT-7-1', empNo: 'E100', offsetMinutes: 540 };
const account = { name: 'A', hospital_name: 'H', business_no: '1234567890', rep_name: 'R', postal_code: '06000', address1: 'a1', address2: null,
  address: 'a1 a2', institution_code: '12345678', start_date: '2020-03-01', license_number: 'L1', tax_email: 'x@y.z', dental_clinic_type: 'BC505800',
  phone: '02-000', website: null, erp_emp_no: null, erp_code: 'C001' };
const contract = { name: 'K', contract_date: '2026-12-01', approval_requested_at: '2026-12-01T01:02:03.000Z', package_type: 'SD700100',
  package_detail: 'SD702753', package_name: 'P', product_amount: 1000, goods_amount: 200, amount: 1200, package_division: 'SD707100',
  currency: 'BC400KRW', surcharge_rate: 1.5, new_contract: true, renewal: false, closed: false, erp_contract_no: 'K-9' };
const plan = { line_no: 1, method: 'BC527310', installments: 1, first_amount: 1200, first_date: '2026-12-10', due_date: '2026-12-31' };

test('an account becomes one BCV100_CRM row with the request flags and the relay clock', () => {
  const b = m.accountRows(account, { ...base, uKey: 'DIOCRM-AC-3-1' });
  assert.equal(b.ok, true);
  const v = b.rows[0].values;
  assert.equal(b.rows[0].table, 'BCV100_CRM');
  assert.equal(v.hosp_nm, 'H'); assert.equal(v.sal_kd, 'BC505800'); assert.equal(v.open_dt, '2020-03-01T00:00:00');
  assert.equal(v.sfdc_id, 'DIOCRM-AC-3-1'); assert.equal(v.emp_no, 'E100');
  assert.deepEqual([v.sfdc_data, v.erp_data, v.itrg_cdt], ['1', '0', { now: true }]);
});

test('an empty required value refuses the send and names the relay columns', () => {
  const b = m.accountRows({ ...account, business_no: ' ', tax_email: null }, base);
  assert.deepEqual(b, { ok: false, missing: ['BCV100_CRM.biz_no', 'BCV100_CRM.email'] });
});

test('a contract goes with its payment plan lines; times turn into the ERP local time', () => {
  const b = m.contractRows(contract, account, [{ ...plan, line_no: 2 }, plan], base);
  assert.equal(b.ok, true);
  assert.deepEqual(b.rows.map(r => [r.table, r.values.U_Key]), [['SSF100_CRM', 'DIOCRM-CT-7-1'], ['SDC130_CRM', 'DIOCRM-CT-7-1-P1'], ['SDC130_CRM', 'DIOCRM-CT-7-1-P2']]);
  const c = b.rows[0].values;
  assert.equal(c.cont_appr_req_date, '2026-12-01T10:02:03.000');
  assert.deepEqual([c.cont_cust_cd, c.cont_kind_bc, c.cont_method_bc, c.pkg_bc, c.cury_bc], ['C001', 'SD700100', 'SD702753', 'SD707100', 'BC400KRW']);
  assert.deepEqual([c.cont_made_amt, c.cont_good_amt, c.cont_cond_amt, c.new_yn, c.re_yn], [1000, 200, 1200, 'Y', 'N']);
  assert.deepEqual([b.rows[1].values.U_Key_SSF100, b.rows[1].values.setl_amt, b.rows[1].values.setl_date], ['DIOCRM-CT-7-1', 1200, '2026-12-10T00:00:00']);
});

test('a contract whose account has no ERP code is refused', () => {
  assert.deepEqual(m.contractRows(contract, { ...account, erp_code: null }, [], base), { ok: false, missing: ['SSF100_CRM.cont_cust_cd'] });
});

test('an order sends a row a line with the entry code; no lines or no product code refuses it', () => {
  const order = { order_date: '2026-12-11', order_type: 'SD250100', delivery_type: 'BC9123', quick: true, ship_name: 'S' };
  const lines = [{ item: { line_no: 2, quantity: 3 }, product: { item_code: 'I2', model: 'M2' } }, { item: { line_no: 1, quantity: 1 }, product: { item_code: 'I1', model: 'M1' } }];
  const b = m.orderRows(order, lines, contract, account, { ...base, uKey: 'DIOCRM-OR-5-1' }, m.DEFAULT_SEND_SETTINGS);
  assert.equal(b.ok, true);
  assert.deepEqual(b.rows.map(r => [r.values.U_Seq, r.values.itm_cd, r.values.so_qty]), [[1, 'I1', 1], [2, 'I2', 3]]);
  assert.deepEqual([b.rows[0].values.ent_bc, b.rows[0].values.cont_no, b.rows[0].values.quick_yn, b.rows[0].values.cdt], ['SD202960', 'K-9', 'Y', { now: true }]);
  assert.deepEqual(m.orderRows(order, [], contract, account, base, m.DEFAULT_SEND_SETTINGS), { ok: false, missing: ['SDB100_CRM.U_Seq'] });
  const noCode = m.orderRows(order, [{ item: { line_no: 1, quantity: 1 }, product: undefined }], contract, account, base, m.DEFAULT_SEND_SETTINGS);
  assert.deepEqual(noCode, { ok: false, missing: ['SDB100_CRM.itm_cd', 'SDB100_CRM.model_cd'] });
});

test('the ERP answers: registered with its code, refused without it, nothing while erp_data is not 1', () => {
  assert.equal(m.contractAnswer({ erp_data: '0', cont_no: null }), undefined);
  assert.deepEqual(m.contractAnswer({ erp_data: '1', cont_no: 'K-1 ' }).values,
    { integration_status: 'V04', status: 'APPROVED', erp_contract_no: 'K-1', approval_office: 'V03', approval_sales: 'V03', integration_error: null });
  const no = m.contractAnswer({ erp_data: '1', cont_no: null, stat_bc1: 'X' });
  assert.equal(no.ok, false);
  assert.deepEqual([no.values.status, no.values.integration_status, no.values.integration_error], ['REJECTED', 'V03', 'ERP_REFUSED stat_bc1=X stat_bc2=-']);
  assert.deepEqual(m.accountAnswer({ erp_data: '1', cust_cd: 'C9', use_yn: 'Y' }).values, { integration_status: 'V04', erp_code: 'C9', erp_in_use: true, integration_fail_reason: null });
});

test('an order is answered when every line is; each line gets its ERP line number', () => {
  assert.equal(m.orderAnswer([{ erp_data: '1', erp_so_no: 'S1', U_Seq: '1' }, { erp_data: '0', U_Seq: '2' }]), undefined);
  const a = m.orderAnswer([{ erp_data: '1', erp_so_no: 'S1', erp_so_sq: '10', U_Seq: '1' }, { erp_data: '1', erp_so_no: 'S1', erp_so_sq: '20', U_Seq: '2' }]);
  assert.equal(a.values.erp_order_no, 'S1');
  assert.deepEqual(a.lines, [{ seq: 1, values: { erp_line_no: 10 } }, { seq: 2, values: { erp_line_no: 20 } }]);
});

test('send keys: prefix, record id, attempt', () => {
  assert.equal(m.sendKey(m.sendObject('contract'), '7', 2), 'DIOCRM-CT-7-2');
  assert.deepEqual(m.SEND_OBJECTS.map(d => [d.object, d.code, d.table]), [['account', 'IF-ERP-002', 'BCV100_CRM'], ['contract', 'IF-ERP-004', 'SSF100_CRM'], ['order', 'IF-ERP-007', 'SDB100_CRM']]);
});
