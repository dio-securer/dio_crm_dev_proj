// The real-database scripts (scripts/meta-db) that can be checked without a database: the synthetic company id is
// always negative, and every parameter of a script transaction goes through the backend's typed binding.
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

  it('binds every parameter of a script transaction (and of a single query) through the given bindParams, and refuses to run without it', () => {
    const result = run(`import { transactional } from './db.mjs';
      const calls = [], log = [];
      const sql = { Transaction: class { async begin() { log.push('begin'); } async commit() { log.push('commit'); } async rollback() { log.push('rollback'); } },
        Request: class { async query(text) { log.push(text); return { recordset: [] }; } } };
      const bind = (req, params, types) => calls.push({ isRequest: req instanceof sql.Request, params, sameSql: types === sql });
      await transactional(sql, {}, bind).transaction(q => q('SELECT 1', { a: 1 }));
      await transactional(sql, {}, bind).query('SELECT 2', { b: 2 });
      let refused = ''; try { transactional(sql, {}); } catch (e) { refused = e.message; }
      console.log(JSON.stringify({ calls, log, refused }));`);
    expect(result).toEqual({ calls: [{ isRequest: true, params: { a: 1 }, sameSql: true }, { isRequest: true, params: { b: 2 }, sameSql: true }], log: ['begin', 'SELECT 1', 'commit', 'SELECT 2'], refused: 'transactional needs the backend bindParams' });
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
        ntlm: secretsOf({ authentication: { options: { password: 'pw-ntlm' } } }), none: secretsOf({ connectionString: 'x' }),
        long: errorLine(new Error('x'.repeat(1000))).length, plain: errorLine('text'), empty: errorLine(null),
      }));`);
    expect(result).toEqual({
      wrapped: "EPARAM | Validation failed for parameter 'p0'. Out of range. | Out of range.",
      same: 'boom', extra: 'INVALID_RECORD [1] | bad',
      login: 'ELOGIN | Login failed with *** | inner *** | root cause',
      ntlm: ['pw-ntlm'], none: [], long: 300, plain: 'text', empty: 'null',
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
});
