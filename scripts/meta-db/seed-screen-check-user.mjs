#!/usr/bin/env node
// F11-7 browser check on the owner's PC (dio decision 2026-12-03 06:35Z, "테스트 계정 만들기"): one sign-in account of the
// synthetic company -1 for looking at the engine screens against the real backend. Only company -1; nothing of a real company
// is read or changed. The account gets the role SALES_REP (lead conversion, record picker, planning an activity: the published
// settings grant by role code). A database without that role row (only CRM_ADMIN on the owner's PC, 2026-12-03) gets it here,
// marked by its name, with no database permissions; --remove deletes it again if it is marked and no other account holds it.
//   --admin   also gives it the role SCREEN_CHECK_ADMIN, which holds config.edit and config.publish.scope (code and version
//             screens). That role is made here, is given to no one else, and is removed by --remove. It widens what that one
//             account may do, so it is run only with the owner's word.
//   --remove  turns the account off, takes its roles and sign-ins away, and removes SCREEN_CHECK_ADMIN.
// The password comes from CRM_SCREEN_CHECK_PASSWORD only (at least 12 characters). It is never printed or stored; only its
// bcrypt hash is written. Connection settings as the other meta-db scripts (settings.mjs).
//
// Windows PowerShell:  pnpm build; $env:CRM_SCREEN_CHECK_PASSWORD='<your choice>'; node scripts/meta-db/seed-screen-check-user.mjs --admin
// Sign in with login id screen.check.f11 (serve-screens.mjs shows where). Result: .guard/real-db/screen-check-user-<time>.json
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY, backendRequire, dist, must, repo, stepper } from './check-common.mjs';
import { openPool, transactional, writeResult } from './db.mjs';
import { secretsOf, settingsFrom } from './settings.mjs';

const PG_SQL = () => backendRequire(path.join(repo, 'backend/dist/src/database/pg-sql.js'));

export const LOGIN = 'screen.check.f11';
// Another login id for the same kind of account (run-server-smoke.mjs uses its own, so the owner's account is left alone).
export const loginFrom = env => { const v = (env.CRM_SCREEN_CHECK_LOGIN ?? '').trim() || LOGIN; if (!/^[a-z0-9.]{3,40}$/.test(v)) throw new Error('CRM_SCREEN_CHECK_LOGIN: 3 to 40 of a-z, 0-9 and .'); return v; };
export const ADMIN_ROLE = 'SCREEN_CHECK_ADMIN';
export const ADMIN_GRANTS = ['config.edit', 'config.publish.scope'];
const SALES_ROLE = 'SALES_REP';
export const SALES_MARK = 'SALES_REP (screen check F11)';

const USER_SQL = `MERGE INTO crm_user t
USING (SELECT @company::bigint AS company_id, @login::varchar AS login_id) s
ON t.company_id = s.company_id AND t.login_id = s.login_id
WHEN MATCHED THEN UPDATE SET password_hash = @hash, is_active = true, deleted_yn = false, user_name = @name, updated_at = now()
WHEN NOT MATCHED THEN INSERT (company_id, login_id, user_name, password_hash) VALUES (s.company_id, s.login_id, @name, @hash)`;
const USER_ID_SQL = 'SELECT user_id FROM crm_user WHERE company_id = @company AND login_id = @login';
const ROLE_OF_USER_SQL = `INSERT INTO crm_user_role (user_id, role_id)
SELECT @user::bigint, r.role_id FROM crm_role r WHERE r.role_code = @role
  AND NOT EXISTS (SELECT 1 FROM crm_user_role x WHERE x.user_id = @user::bigint AND x.role_id = r.role_id)`;
const ROLE_SQL = `INSERT INTO crm_role (role_code, role_name, data_scope)
SELECT @role::varchar, @name::varchar, 'SELF' WHERE NOT EXISTS (SELECT 1 FROM crm_role WHERE role_code = @role::varchar)`;
const GRANT_SQL = [`INSERT INTO crm_permission (permission_code, permission_name)
SELECT @code::varchar, @code::varchar WHERE NOT EXISTS (SELECT 1 FROM crm_permission WHERE permission_code = @code::varchar)`,
`INSERT INTO crm_role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM crm_role r JOIN crm_permission p ON p.permission_code = @code
WHERE r.role_code = @role AND NOT EXISTS (SELECT 1 FROM crm_role_permission x WHERE x.role_id = r.role_id AND x.permission_id = p.permission_id)`];
const THE_USER = '(SELECT user_id FROM crm_user WHERE company_id = @company AND login_id = @login)';
// One statement at a time, in this order (PostgreSQL takes one statement per request when values are bound).
const REMOVE_SQL = [
  `UPDATE crm_user SET is_active = false, updated_at = now() WHERE user_id IN ${THE_USER}`,
  `UPDATE crm_refresh_token SET revoked_at = now() WHERE user_id IN ${THE_USER} AND revoked_at IS NULL`,
  `DELETE FROM crm_user_role WHERE user_id IN ${THE_USER}`,
  'DELETE FROM crm_user_role ur USING crm_role r WHERE r.role_id = ur.role_id AND r.role_code = @role',
  'DELETE FROM crm_role_permission rp USING crm_role r WHERE r.role_id = rp.role_id AND r.role_code = @role',
  'DELETE FROM crm_role WHERE role_code = @role',
  `DELETE FROM crm_role r WHERE r.role_code = @sales AND r.role_name = @mark
    AND NOT EXISTS (SELECT 1 FROM crm_user_role ur WHERE ur.role_id = r.role_id)
    AND NOT EXISTS (SELECT 1 FROM crm_role_permission rp WHERE rp.role_id = r.role_id)`,
];
const ROLES_SQL = `SELECT r.role_code FROM crm_user_role ur JOIN crm_role r ON r.role_id = ur.role_id
JOIN crm_user u ON u.user_id = ur.user_id WHERE u.company_id = @company AND u.login_id = @login AND u.is_active = true ORDER BY r.role_code`;
const HOLDERS_SQL = `SELECT COUNT(*) AS n FROM crm_user_role ur JOIN crm_role r ON r.role_id = ur.role_id
JOIN crm_user u ON u.user_id = ur.user_id WHERE r.role_code = @role AND NOT (u.company_id = @company AND u.login_id = @login)`;

async function main() {
  const args = new Set(process.argv.slice(2)), admin = args.has('--admin'), remove = args.has('--remove');
  const started = new Date().toISOString();
  const { steps, secrets, step } = stepper();
  let pool, cfg;
  try {
    must(!(admin && remove), '--admin and --remove together');
    const password = (process.env.CRM_SCREEN_CHECK_PASSWORD ?? '').trim();
    if (!remove) await step('password from CRM_SCREEN_CHECK_PASSWORD', async () => { must(password.length >= 12, 'CRM_SCREEN_CHECK_PASSWORD must have at least 12 characters'); secrets.push(password); });
    let conn;
    cfg = await step('settings', async () => { conn = settingsFrom(process.env); secrets.push(...secretsOf(conn.config)); return { ...conn.summary, company: COMPANY }; });
    await step('load driver', async () => { backendRequire(conn.driverModule); });
    delete steps[steps.length - 1].detail;
    await step('connect', async () => { pool = await openPool(backendRequire, PG_SQL(), conn.config); });
    const db = transactional(pool, PG_SQL());
    const login = loginFrom(process.env);
    const at = { company: COMPANY, login, role: ADMIN_ROLE, sales: SALES_ROLE, mark: SALES_MARK };
    if (remove) {
      await step('turn the account off, remove its roles, SCREEN_CHECK_ADMIN and a SALES_REP made here', () => db.transaction(async q => { for (const text of REMOVE_SQL) await q(text, at); }));
      await step('no active account, no SCREEN_CHECK_ADMIN', async () => {
        must(!(await db.query(ROLES_SQL, at)).recordset.length, 'the account still has roles');
        must(!(await db.query('SELECT 1 AS x FROM crm_role WHERE role_code = @role', at)).recordset.length, 'SCREEN_CHECK_ADMIN is still there');
        const kept = (await db.query('SELECT role_name FROM crm_role WHERE role_code = @sales', at)).recordset[0];
        return { salesRepRole: kept ? (kept.role_name === SALES_MARK ? 'kept (held by another account)' : 'kept (not made here)') : 'absent' };
      });
    } else {
      await step('the login id is not used by a real company (it would win at sign-in)', async () => {
        const n = (await db.query('SELECT COUNT(*) AS n FROM crm_user WHERE login_id = @login AND company_id >= 0', at)).recordset[0].n;
        must(Number(n) === 0, `${login} is a login of a real company`);
      });
      await step('company -1 exists; role SALES_REP is active or missing (then it is made here)', async () => {
        must((await db.query('SELECT 1 AS x FROM crm_company WHERE company_id = @company', at)).recordset.length, 'no company -1: run seed-virtual-erp-org.mjs');
        const row = (await db.query('SELECT is_active, role_name FROM crm_role WHERE role_code = @sales', at)).recordset[0];
        must(!row || row.is_active, 'role SALES_REP is turned off in this database');
        return { salesRepRole: row ? (row.role_name === SALES_MARK ? 'made by an earlier run' : 'existing') : 'made here' };
      });
      const hash = await backendRequire('bcryptjs').hash(password, 10);
      await step(`account ${login} of company -1 with role SALES_REP${admin ? ' and SCREEN_CHECK_ADMIN' : ''}`, () => db.transaction(async q => {
        await q(USER_SQL, { ...at, hash, name: 'Screen check F11' });
        const user = (await q(USER_ID_SQL, at)).recordset[0].user_id;
        await q(ROLE_SQL, { role: SALES_ROLE, name: SALES_MARK });
        await q(ROLE_OF_USER_SQL, { user, role: SALES_ROLE });
        if (admin) {
          await q(ROLE_SQL, { role: ADMIN_ROLE, name: ADMIN_ROLE });
          for (const code of ADMIN_GRANTS) for (const text of GRANT_SQL) await q(text, { role: ADMIN_ROLE, code });
          await q(ROLE_OF_USER_SQL, { user, role: ADMIN_ROLE });
        } else await q('DELETE FROM crm_user_role ur USING crm_role r WHERE r.role_id = ur.role_id AND ur.user_id = @user AND r.role_code = @role', { user, role: ADMIN_ROLE });
      }).then(() => undefined));
      await step('read back: roles of the account; SCREEN_CHECK_ADMIN held by no one else', async () => {
        const roles = (await db.query(ROLES_SQL, at)).recordset.map(r => r.role_code);
        must(roles.includes(SALES_ROLE) && roles.includes(ADMIN_ROLE) === admin, `roles: ${roles.join(', ')}`);
        must(Number((await db.query(HOLDERS_SQL, at)).recordset[0].n) === 0, 'another account holds SCREEN_CHECK_ADMIN');
        const sales = (await db.query('SELECT COUNT(*) AS n FROM crm_role_permission rp JOIN crm_role r ON r.role_id = rp.role_id WHERE r.role_code = @sales AND r.role_name = @mark', at)).recordset[0].n;
        must(Number(sales) === 0, 'a SALES_REP made here holds database permissions');
        return { login, roles };
      });
    }
  } catch { /* recorded in steps */ } finally {
    if (pool) await pool.close().catch(() => undefined);
  }
  const verdict = steps.length > 0 && steps.every(s => s.ok) && steps.some(s => s.name.startsWith(remove ? 'no active' : 'read back')) ? 'PASS' : 'FAIL';
  writeResult(repo, 'screen-check-user', { kind: 'REAL', check: `F11-7 screen check account (${remove ? 'remove' : admin ? 'admin' : 'sales'})`, verdict, started, finished: new Date().toISOString(), target: cfg ?? null, steps });
  process.exitCode = verdict === 'PASS' ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
