// The real-database scripts (scripts/meta-db) that can be checked without a database: the synthetic company id is
// always negative, and every statement of a script goes through the backend's pg-sql.
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';

const dir = path.resolve(__dirname, '../../../scripts/meta-db');
function run(code: string): any {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, encoding: 'utf8' });
  return JSON.parse(out);
}

describe('scripts/meta-db', () => {
  it('accepts only a negative company id for the engine API check, default -4242', () => {
    const tried = ['', '  ', '-4242', '-1', '-2147483647', '0', '1', '4242', '-0', '-2147483648', '-1.5', 'abc', '-1e3', '- 5', '--5', '-99999999999'];
    const result = run(`import { checkCompanyId } from './settings.mjs';
      const out = {}; for (const raw of ${JSON.stringify(tried)}) { try { out[raw] = checkCompanyId({ CRM_ENGINE_CHECK_COMPANY_ID: raw }); } catch (e) { out[raw] = e.message.includes('negative') ? 'refused' : e.message; } }
      out.unset = checkCompanyId({});
      console.log(JSON.stringify(out));`);
    expect(result).toEqual({ '': -4242, '  ': -4242, '-4242': -4242, '-1': -1, '-2147483647': -2147483647, unset: -4242,
      '0': 'refused', '1': 'refused', '4242': 'refused', '-0': 'refused', '-2147483648': 'refused', '-1.5': 'refused', abc: 'refused', '-1e3': 'refused', '- 5': 'refused', '--5': 'refused', '-99999999999': 'refused' });
  });

  it('runs a script transaction and a single query through the backend pg-sql (@name binding, same result shape), and refuses to run without it', () => {
    const result = run(`import { transactional } from './db.mjs';
      const log = [];
      const runner = name => ({ async query(text, values) { log.push([name, text, values ?? null]); if (text === 'SELECT fail') throw new Error('boom'); return { rows: [{ n: 1 }], rowCount: 1 }; } });
      const pool = { ...runner('pool'), async connect() { return { ...runner('client'), release() { log.push(['client', 'release', null]); } }; } };
      const pgSql = { toPositional: (text, params) => ({ text: text.replace('@a', '$1'), values: Object.values(params) }), toResult: a => ({ recordset: a.rows, rowsAffected: [a.rowCount] }) };
      const inTx = await transactional(pool, pgSql).transaction(q => q('SELECT @a', { a: 1 }));
      const alone = await transactional(pool, pgSql).query('SELECT 2');
      let failed = ''; try { await transactional(pool, pgSql).transaction(q => q('SELECT fail')); } catch (e) { failed = e.message; }
      let refused = ''; try { transactional(pool); } catch (e) { refused = e.message; }
      console.log(JSON.stringify({ inTx, alone, failed, refused, log }));`);
    expect(result).toEqual({
      inTx: { recordset: [{ n: 1 }], rowsAffected: [1] }, alone: { recordset: [{ n: 1 }], rowsAffected: [1] }, failed: 'boom', refused: 'transactional needs the backend pg-sql',
      log: [['client', 'BEGIN', null], ['client', 'SELECT $1', [1]], ['client', 'COMMIT', null], ['client', 'release', null], ['pool', 'SELECT 2', []],
        ['client', 'BEGIN', null], ['client', 'SELECT fail', []], ['client', 'ROLLBACK', null], ['client', 'release', null]],
    });
  });

  it('fills the unset connection values from the server file backend/.env; a variable that is set wins (F15)', () => {
    const result = run(`import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
      import { metaDbFromEnvText, settingsFrom } from './settings.mjs';
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'envfile-')), '.env');
      fs.writeFileSync(file, '# comment\\nCRM_DB_SERVER=localhost\\r\\nCRM_DB_PORT=5433\\nCRM_DB_DATABASE="dio_crm"\\nCRM_DB_USER=crm_app\\nCRM_DB_PASSWORD=pw x\\nOTHER=1\\n');
      const fromFile = settingsFrom({}, file).config, mixed = settingsFrom({ CRM_META_DB_DATABASE: 'other' }, file).config;
      let missing = ''; try { settingsFrom({}, file + '.none'); } catch (e) { missing = e.message; }
      console.log(JSON.stringify({ fromFile: [fromFile.host, fromFile.port, fromFile.database, fromFile.user, fromFile.password], db: mixed.database, missing,
        meta: metaDbFromEnvText('CRM_META_DB_USER=a\\nCRM_DB_USER=b') }));`);
    expect(result).toEqual({ fromFile: ['localhost', 5433, 'dio_crm', 'crm_app', 'pw x'], db: 'other',
      missing: 'missing environment variables: CRM_META_DB_SERVER, CRM_META_DB_DATABASE, CRM_META_DB_USER, CRM_META_DB_PASSWORD', meta: { CRM_META_DB_USER: 'a' } });
  });

  it('records a failed step with its code, its message and the driver\'s own message, never the password', () => {
    const result = run(`import { errorLine } from './db.mjs';
      import { secretsOf } from './settings.mjs';
      const wrapped = Object.assign(new Error('Validation failed for parameter \\'p0\\'. Out of range.'), { code: 'EPARAM', originalError: new TypeError('Out of range.\\n  at somewhere') });
      const login = Object.assign(new Error('Login failed with hunter2-pw'), { code: 'ELOGIN', originalError: Object.assign(new Error('inner hunter2-pw'), { cause: new Error('root cause') }) });
      console.log(JSON.stringify({
        wrapped: errorLine(wrapped),
        same: errorLine(Object.assign(new Error('boom'), { originalError: new Error('boom') })),
        extra: errorLine(Object.assign(new Error('bad'), { code: 'INVALID_RECORD' }), ' [1]'),
        login: errorLine(login, '', secretsOf({ password: 'hunter2-pw' })),
        none: secretsOf({ connectionString: 'x' }),
        long: errorLine(new Error('x'.repeat(1000))).length, plain: errorLine('text'), empty: errorLine(null),
      }));`);
    expect(result).toEqual({
      wrapped: "EPARAM | Validation failed for parameter 'p0'. Out of range. | Out of range.",
      same: 'boom', extra: 'INVALID_RECORD [1] | bad',
      login: 'ELOGIN | Login failed with *** | inner *** | root cause',
      none: [], long: 300, plain: 'text', empty: 'null',
    });
  });
  it('reads the declared widenings (P6) from guard-raises.json as { file, to }, and nothing when the file is missing', () => {
    const result = run(`import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
      import { declaredWidenings } from './db.mjs';
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raises-'));
      const none = declaredWidenings(tmp);
      fs.writeFileSync(path.join(tmp, 'guard-raises.json'), JSON.stringify({ raises: [
        { rule: 'P6', file: 'metadata/objects/lead/access.json', from: null, to: { kind: 'subtree', ownerField: 'owner_name' }, reason: 'r', changeId: 'F2-7' },
        { rule: 'P1', guardRule: 'G04', file: 'x', from: 1, to: 2, reason: 'r', changeId: 'F2-7' }, { rule: 'P6', file: 'y' }, null] }));
      const some = declaredWidenings(tmp);
      fs.writeFileSync(path.join(tmp, 'guard-raises.json'), JSON.stringify({ raises: 'x' }));
      console.log(JSON.stringify({ none, some, broken: declaredWidenings(tmp) }));
      fs.rmSync(tmp, { recursive: true });`);
    expect(result).toEqual({ none: [], some: [{ file: 'metadata/objects/lead/access.json', to: { kind: 'subtree', ownerField: 'owner_name' } }], broken: [] });
  });
  it('also counts the declarations of earlier committed versions of guard-raises.json (removed after their PR merged)', () => {
    const result = run(`import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
      import { declaredWidenings } from './db.mjs';
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raises-git-'));
      const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: tmp, stdio: 'ignore' });
      const write = raises => fs.writeFileSync(path.join(tmp, 'guard-raises.json'), JSON.stringify({ raises }));
      const grant = role => ({ rule: 'P6', file: 'metadata/security/profiles.json', from: null, to: { kind: 'grant-widened', role, gained: 'lead:delete' }, reason: 'r', changeId: 'REQ-4' });
      git('init', '-q'); write([grant('SALES_REP')]); git('add', '.'); git('commit', '-q', '-m', 'a');
      write([]); git('commit', '-q', '-am', 'b');
      write([grant('CRM_ADMIN')]);
      const roles = declaredWidenings(tmp).map(w => w.to.role);
      fs.rmSync(tmp, { recursive: true, force: true });
      console.log(JSON.stringify({ roles }));`);
    expect(result).toEqual({ roles: ['CRM_ADMIN', 'SALES_REP'] });
  });

  it('migrate-legacy-leads: a dry run for any company, --apply only for company -1 (F9); the report shows no phone or e-mail', () => {
    const result = run(`import { parseMigrateArgs, reportMarkdown } from './migrate-legacy-leads.mjs';
      const tried = [['--company', '1'], ['--company', '-1', '--apply'], ['--company', '1', '--apply'], ['--apply'], ['--company', '0'], ['--company', 'x'], ['--company', '1', '--company', '2'], ['--more']];
      const parsed = tried.map(a => { const r = parseMigrateArgs(a); return r.error ? 'refused' : r; });
      const md = reportMarkdown({ apply: false, company: 1, runId: 'r', rows: 2, sourceTable: 'crm_lead', counts: { NEW: 1, REFUSED: 1 }, refusals: { 'UNKNOWN_CODE status': 1 }, notes: {},
        left: [{ source: 'provider_no', reason: 'IDENTIFYING' }], examples: [{ sourceId: 'A1', name: 'Alpha | Clinic', outcome: 'REFUSED', errors: [{ code: 'UNKNOWN_CODE', field: 'status' }] }] }, 'T');
      console.log(JSON.stringify({ parsed, md }));`);
    expect(result.parsed).toEqual([{ company: 1, apply: false }, { company: -1, apply: true }, 'refused', 'refused', 'refused', 'refused', 'refused', 'refused']);
    expect(result.md).toContain('| A1 | Alpha / Clinic | REFUSED | UNKNOWN_CODE status |');
    expect(result.md).toContain('- provider_no: IDENTIFYING');
  });

  it('moves dental_clinic_type V01..V05 to BC505 by the confirmed pairs, counts other values and refuses unsafe names', () => {
    const result = run(`import { parseArgs, physicalNames, plan, updateSql } from './move-dental-clinic-type.mjs';
      const names = physicalNames([{ scope: '', name_key: 'account', physical: 'crm_obj_account', retired: null },
        { scope: 'crm_obj_account', name_key: 'dental_clinic_type', physical: 'f_dental_clinic_type_r2', retired: null }]);
      let bad = 'accepted'; try { physicalNames([{ scope: '', name_key: 'account', physical: 'x"; DROP', retired: null }]); } catch { bad = 'refused'; }
      const p = plan([{ value: 'V01', n: '3' }, { value: 'V05', n: 1 }, { value: 'BC505800', n: 2 }, { value: null, n: 4 }, { value: 'X9', n: 1 }]);
      console.log(JSON.stringify({ names, bad, p, sql: updateSql('crm_obj_account', 'f_dental_clinic_type'),
        args: [parseArgs([]), parseArgs(['--apply']), parseArgs(['--force'])] }));`);
    expect(result.names).toEqual({ table: 'crm_obj_account', column: 'f_dental_clinic_type_r2' });
    expect(result.bad).toBe('refused');
    expect(result.p).toEqual({ change: { V01: 3, V05: 1 }, already: 2, empty: 4, unknown: { X9: 1 } });
    expect(result.sql).toContain(`WHEN 'V01' THEN 'BC505800' WHEN 'V02' THEN 'BC505600' WHEN 'V03' THEN 'BC505700' WHEN 'V04' THEN 'BC505850' WHEN 'V05' THEN NULL`);
    expect(result.sql).toContain(`WHERE "f_dental_clinic_type" IN ('V01', 'V02', 'V03', 'V04', 'V05')`);
    expect(result.args).toEqual([{ apply: false }, { apply: true }, { error: 'unknown argument: --force' }]);
  });
});
