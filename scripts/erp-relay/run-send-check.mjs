#!/usr/bin/env node
// F13b-5: the send's T-SQL on a real SQL Server, against the synthetic relay DB that make-test-relay.mjs makes (never on
// 158). Writes a contract with two payment plan lines, an account (its bigint id numbered by the writer) and an order of two
// lines through RelayWriter, reads them back, writes the same requests again (nothing more is written), reads the answers
// after an ERP-like update, and checks that a request naming a missing column writes nothing. Synthetic data only.
//   CRM_ERP_RELAY_ADMIN_PASSWORD=... node scripts/erp-relay/run-send-check.mjs [--port 14333] [--database dio_relay_test]
// Built backend and engine needed (pnpm build). Exit code 0 only on PASS.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const backend = createRequire(path.join(repo, 'backend/package.json'));
const sql = backend('mssql');
const engine = backend('@dio-crm/engine');
const { RelayWriter } = backend(path.join(repo, 'backend/dist/src/integration/erp-relay/relay-write.tsql.js'));

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const host = arg('--host', '127.0.0.1'), port = Number(arg('--port', '14333')), database = arg('--database', 'dio_relay_test');
const password = process.env.CRM_ERP_RELAY_ADMIN_PASSWORD;
if (!password) { console.error('set CRM_ERP_RELAY_ADMIN_PASSWORD'); process.exit(2); }
if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(database) || ['127.0.0.1', 'localhost'].indexOf(host) < 0) { console.error('a plain database name on a local server only'); process.exit(2); }

const settings = {
  config: { server: host, port, database, user: 'sa', password, connectionTimeout: 15000, requestTimeout: 60000, pool: { max: 2, min: 0 },
    options: { encrypt: true, trustServerCertificate: true, readOnlyIntent: true, appName: 'dio-crm-send-check' } },
  schema: 'dbo', lockTimeoutMs: 5000, target: { port, database, encrypt: true },
};
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failures.push(name); };

const base = { coCd: '01', uKey: 'DIOCRM-CT-9001-1', empNo: 'E100', offsetMinutes: 540 };
const account = { name: 'A', hospital_name: 'H', business_no: '1234567890', rep_name: 'R', postal_code: '06000', address: 'Seoul 1', institution_code: '12345678',
  start_date: '2020-03-01', tax_email: 'x@y.z', dental_clinic_type: 'BC505800', phone: '02-000', erp_code: 'C001' };
const contract = { name: 'K', contract_date: '2026-12-01', approval_requested_at: '2026-12-01T01:02:03.456Z', package_type: 'SD700100', package_detail: 'SD702753',
  package_name: 'P', product_amount: 1234567.123456, goods_amount: 0, amount: 1234567.123456, package_division: 'SD707100', currency: 'BC400KRW',
  surcharge_rate: 1.25, new_contract: true, erp_contract_no: 'K-9' };
const plans = [{ line_no: 1, method: 'BC527310', installments: 1, first_amount: 1000000, first_date: '2026-12-10' },
  { line_no: 2, method: 'BC527320', installments: 3, first_amount: 234567.123456, first_date: '2027-01-10', due_date: '2027-03-10' }];

const writer = await RelayWriter.open(settings);
const pool = await new sql.ConnectionPool({ ...settings.config, options: { ...settings.config.options, readOnlyIntent: false } }).connect();
try {
  await pool.request().batch('DELETE FROM dbo.SSF100_CRM; DELETE FROM dbo.SDC130_CRM; DELETE FROM dbo.BCV100_CRM; DELETE FROM dbo.SDB100_CRM;');
  const c = engine.contractRows(contract, account, plans, base);
  check('contract rows built', c.ok);
  check('contract written', (await writer.writeRequest(c.rows, engine.NEXT_NUMBER)) === 'WRITTEN');
  check('written again: nothing more', (await writer.writeRequest(c.rows, engine.NEXT_NUMBER)) === 'ALREADY_THERE');
  const [k] = (await pool.request().query(`SELECT U_Key, co_cd, CONVERT(varchar(23), cont_appr_req_date, 126) AS req, CONVERT(varchar(10), cont_date, 23) AS d,
    CONVERT(varchar(41), cont_cond_amt) AS amt, CONVERT(varchar(20), cont_install_rate) AS rate, sfdc_data, erp_data, new_yn,
    DATEDIFF(second, itrg_cdt, GETDATE()) AS age FROM dbo.SSF100_CRM`)).recordset;
  check('contract values on 158', k.U_Key === base.uKey && k.co_cd === '01' && k.req === '2026-12-01T10:02:03.457' && k.d === '2026-12-01'
    && k.amt === '1234567.123456' && k.rate === '1.250' && k.sfdc_data === '1' && k.erp_data === '0' && k.new_yn === 'Y' && k.age >= 0 && k.age < 60,
    JSON.stringify({ ...k, U_Key: undefined }));
  const p = (await pool.request().query('SELECT U_Key, U_Key_SSF100, setl_line_seq, CONVERT(varchar(41), setl_amt) AS amt, CONVERT(varchar(10), sf_due_date, 23) AS due FROM dbo.SDC130_CRM ORDER BY setl_line_seq')).recordset;
  check('payment plan lines on 158', p.length === 2 && p[0].U_Key === `${base.uKey}-P1` && p[1].U_Key_SSF100 === base.uKey && p[1].amt === '234567.123456' && p[0].due === null && p[1].due === '2027-03-10');

  const a1 = engine.accountRows(account, { ...base, uKey: 'DIOCRM-AC-1-1' }), a2 = engine.accountRows(account, { ...base, uKey: 'DIOCRM-AC-2-1' });
  await writer.writeRequest(a1.rows, engine.NEXT_NUMBER); await writer.writeRequest(a2.rows, engine.NEXT_NUMBER);
  const ids = (await pool.request().query('SELECT id, sfdc_id FROM dbo.BCV100_CRM ORDER BY id')).recordset;
  check('account ids numbered by the writer', ids.length === 2 && Number(ids[0].id) === 1 && Number(ids[1].id) === 2 && ids[1].sfdc_id === 'DIOCRM-AC-2-1');

  const lines = [{ item: { line_no: 1, quantity: 2 }, product: { item_code: 'I1', model: 'M1' } }, { item: { line_no: 2, quantity: 1.5 }, product: { item_code: 'I2', model: 'M2' } }];
  const o = engine.orderRows({ order_date: '2026-12-11', order_type: 'SD250100', delivery_type: 'BC9123', quick: true }, lines, contract, account,
    { ...base, uKey: 'DIOCRM-OR-5-1' }, engine.DEFAULT_SEND_SETTINGS);
  check('order written', o.ok && (await writer.writeRequest(o.rows, engine.NEXT_NUMBER)) === 'WRITTEN');
  const ol = (await pool.request().query('SELECT U_Seq, CONVERT(varchar(10), so_dt, 23) AS d, CONVERT(varchar(41), so_qty) AS q, ent_bc FROM dbo.SDB100_CRM ORDER BY U_Seq')).recordset;
  check('order lines on 158', ol.length === 2 && ol[0].d === '2026-12-11' && ol[1].q === '1.500000' && ol[0].ent_bc === 'SD202960', JSON.stringify(ol));

  await pool.request().query("UPDATE dbo.SSF100_CRM SET erp_data = '1', cont_no = 'K-77'");
  await pool.request().query("UPDATE dbo.SDB100_CRM SET erp_data = '1', erp_so_no = 'S-5', erp_so_sq = U_Seq * 10");
  const ca = await writer.answers('SSF100_CRM', [base.uKey, 'NOT-THERE'], engine.ANSWER_COLUMNS.contract);
  check('contract answer read back', ca.length === 1 && engine.contractAnswer(ca[0])?.values.erp_contract_no === 'K-77');
  const oa = engine.orderAnswer(await writer.answers('SDB100_CRM', ['DIOCRM-OR-5-1'], engine.ANSWER_COLUMNS.order));
  check('order answer read back', oa?.values.erp_order_no === 'S-5' && JSON.stringify(oa.lines) === JSON.stringify([{ seq: 1, values: { erp_line_no: 10 } }, { seq: 2, values: { erp_line_no: 20 } }]));

  const bad = { rows: [...c.rows.slice(0, 1).map(r => ({ ...r, values: { ...r.values, U_Key: 'DIOCRM-CT-9002-1', no_such_column: 'x' } }))] };
  let code = '';
  try { await writer.writeRequest(bad.rows, engine.NEXT_NUMBER); } catch (e) { code = e.code; }
  const left = (await pool.request().query("SELECT COUNT(*) AS n FROM dbo.SSF100_CRM WHERE U_Key = 'DIOCRM-CT-9002-1'")).recordset[0].n;
  check('a missing column writes nothing', code === 'RELAY_COLUMN_MISSING' && left === 0);
} finally {
  await writer.close();
  await pool.close();
}
console.log(failures.length ? `[send-check] FAIL ${failures.length}` : '[send-check] PASS (synthetic, local SQL Server)');
process.exit(failures.length ? 1 : 0);
